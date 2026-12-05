/* ===== beat analysis (pure functions; the same text is unit-tested in Node) ===== */
const tick=()=>new Promise(r=>setTimeout(r,0));

function makeFFT(n){
  const levels=Math.round(Math.log2(n));
  const cos=new Float32Array(n/2), sin=new Float32Array(n/2);
  for(let i=0;i<n/2;i++){cos[i]=Math.cos(2*Math.PI*i/n);sin[i]=Math.sin(2*Math.PI*i/n);}
  const rev=new Uint32Array(n);
  for(let i=0;i<n;i++){let r=0;for(let b=0;b<levels;b++)r|=((i>>b)&1)<<(levels-1-b);rev[i]=r;}
  return function(re,im){
    for(let i=0;i<n;i++){
      const j=rev[i];
      if(j>i){let t=re[i];re[i]=re[j];re[j]=t;t=im[i];im[i]=im[j];im[j]=t;}
    }
    for(let size=2;size<=n;size<<=1){
      const half=size>>1, step=n/size;
      for(let i=0;i<n;i+=size){
        for(let j=i,k=0;j<i+half;j++,k+=step){
          const l=j+half;
          const tr=re[l]*cos[k]+im[l]*sin[k];
          const ti=im[l]*cos[k]-re[l]*sin[k];
          re[l]=re[j]-tr; im[l]=im[j]-ti; re[j]+=tr; im[j]+=ti;
        }
      }
    }
  };
}

/* x: mono Float32Array, sr: sample rate. Returns {bpm, beats:[[seconds, strength 0..1, quiet 0/1]], duration, conf} */
async function analyzePCM(x,sr,progress){
  const N=1024, HOP=512, fps=sr/HOP;
  const frames=Math.floor((x.length-N)/HOP);
  if(frames<300)throw new Error('short');
  const fft=makeFFT(N), re=new Float32Array(N), im=new Float32Array(N), win=new Float32Array(N);
  for(let i=0;i<N;i++)win[i]=0.5-0.5*Math.cos(2*Math.PI*i/(N-1));
  const lo=2, hi=Math.min(N/2-1,Math.floor(6000/(sr/N)));
  const prev=new Float32Array(hi+1);
  const env=new Float32Array(frames), rms=new Float32Array(frames);

  for(let f=0;f<frames;f++){
    const o=f*HOP;
    let e=0;
    for(let i=0;i<N;i++){re[i]=x[o+i]*win[i];im[i]=0;}
    for(let i=0;i<HOP;i++){const v=x[o+N/4+i];e+=v*v;}
    rms[f]=Math.sqrt(e/HOP);
    fft(re,im);
    let flux=0;
    for(let k=lo;k<=hi;k++){
      const L=Math.log(1+10*Math.sqrt(re[k]*re[k]+im[k]*im[k]));
      const d=L-prev[k];
      if(d>0)flux+=d;
      prev[k]=L;
    }
    env[f]=flux;
    if((f&255)===255){if(progress)progress(0.75*f/frames);await tick();}
  }

  // remove the slow-moving average so only sudden rises remain, then scale to ~0..1
  const W=Math.round(fps*0.6);
  const pre=new Float64Array(frames+1);
  for(let i=0;i<frames;i++)pre[i+1]=pre[i]+env[i];
  const env2=new Float32Array(frames);
  for(let i=0;i<frames;i++){
    const a=Math.max(0,i-W), b=Math.min(frames,i+W+1);
    env2[i]=Math.max(0,env[i]-(pre[b]-pre[a])/(b-a));
  }
  const sorted=Float32Array.from(env2).sort();
  const p98=sorted[Math.floor(frames*0.98)]||1;
  let envSum=0;
  for(let i=0;i<frames;i++){env2[i]=Math.min(1.5,env2[i]/p98);envSum+=env2[i];}
  const envMean=envSum/frames||1e-6;
  if(progress)progress(0.8);
  await tick();

  const get=pos=>{
    const i=Math.floor(pos);
    if(i<0||i>=frames-1)return 0;
    const fr=pos-i;
    return env2[i]*(1-fr)+env2[i+1]*fr;
  };
  const gridScore=(P,ph)=>{
    let s=0,c=0;
    for(let p=ph;p<frames-1;p+=P){s+=get(p);c++;}
    return c?s/c:0;
  };
  const prior=b=>Math.exp(-0.5*Math.pow(Math.log2(b/118)/0.55,2));

  // coarse tempo + phase search
  let best={sc:-1,bpm:120,ph:0,raw:0};
  for(let bpm=70;bpm<=175;bpm+=0.5){
    const P=fps*60/bpm;
    let bs=0,bph=0;
    for(let ph=0;ph<P;ph+=1){const s=gridScore(P,ph);if(s>bs){bs=s;bph=ph;}}
    const sc=bs*prior(bpm);
    if(sc>best.sc)best={sc:sc,bpm:bpm,ph:bph,raw:bs};
  }
  // fine search around the winner
  let fine={sc:-1,bpm:best.bpm,ph:best.ph};
  for(let bpm=best.bpm-0.8;bpm<=best.bpm+0.8;bpm+=0.05){
    const P=fps*60/bpm;
    for(let ph=best.ph-1.5;ph<=best.ph+1.5;ph+=0.25){
      let p0=ph; while(p0<0)p0+=P;
      const s=gridScore(P,p0);
      if(s>fine.sc)fine={sc:s,bpm:bpm,ph:p0};
    }
  }
  const P=fps*60/fine.bpm;

  // median loudness, to spot silent stretches
  const loud=[];
  for(let i=0;i<frames;i+=4)if(rms[i]>0.002)loud.push(rms[i]);
  loud.sort((a,b)=>a-b);
  const medRms=loud.length?loud[Math.floor(loud.length/2)]:0.05;

  // walk the beat grid, nudging each beat toward the nearest real onset
  const BIAS=0;
  const beats=[];
  const w=Math.max(2,Math.round(P*0.14));
  let t=fine.ph;
  while(t<frames-2){
    let bp=t, bv=-1;
    for(let d=-w;d<=w;d+=0.5){
      const v=get(t+d)*(1-0.4*Math.abs(d)/w);
      if(v>bv){bv=v;bp=t+d;}
    }
    const strong=bv>0.12;
    const snapped=strong?t+0.75*(bp-t):t;
    const fr=Math.round(Math.min(frames-1,Math.max(0,snapped)));
    const quiet=rms[fr]<0.25*medRms?1:0;
    beats.push([(snapped*HOP+N/2)/sr-BIAS,Math.min(1,env2[fr]),quiet]);
    t=t+P+(strong?0.3*(bp-t):0);
  }
  if(progress)progress(1);
  return {bpm:fine.bpm,beats:beats,duration:x.length/sr,conf:fine.sc/envMean};
}

/* ===== tags (ID3v2) ===== */
function decodeText(b){
  const enc=b[0], d=b.subarray(1);
  let s='';
  try{
    if(enc===1||enc===2){
      let le=true,i=0;
      if(enc===1){
        if(d[0]===0xFE&&d[1]===0xFF){le=false;i=2;}
        else if(d[0]===0xFF&&d[1]===0xFE){i=2;}
      }else le=false;
      for(;i+1<d.length;i+=2){
        const c=le?(d[i]|(d[i+1]<<8)):((d[i]<<8)|d[i+1]);
        if(c===0)break;
        s+=String.fromCharCode(c);
      }
    }else if(enc===3){s=new TextDecoder('utf-8').decode(d);}
    else{s=new TextDecoder('latin1').decode(d);}
  }catch(e){}
  return s.replace(/\0/g,'').trim();
}
function readTags(buf){
  const out={title:'',artist:''};
  try{
    const u=new Uint8Array(buf);
    if(u[0]===0x49&&u[1]===0x44&&u[2]===0x33){
      const ver=u[3];
      const size=((u[6]&127)<<21)|((u[7]&127)<<14)|((u[8]&127)<<7)|(u[9]&127);
      let p=10;
      const end=Math.min(u.length,10+size);
      if(u[5]&0x40){
        const es=ver===4?(((u[10]&127)<<21)|((u[11]&127)<<14)|((u[12]&127)<<7)|(u[13]&127)):(u[10]*16777216+(u[11]<<16)+(u[12]<<8)+u[13]+4);
        p+=es;
      }
      const idLen=ver===2?3:4, hdr=ver===2?6:10;
      while(p+hdr<=end){
        let id='';
        for(let i=0;i<idLen;i++)id+=String.fromCharCode(u[p+i]);
        if(!/^[A-Z0-9]{3,4}$/.test(id))break;
        let fs;
        if(ver===2)fs=(u[p+3]<<16)|(u[p+4]<<8)|u[p+5];
        else if(ver===4)fs=((u[p+4]&127)<<21)|((u[p+5]&127)<<14)|((u[p+6]&127)<<7)|(u[p+7]&127);
        else fs=u[p+4]*16777216+(u[p+5]<<16)+(u[p+6]<<8)+u[p+7];
        if(fs<=0||p+hdr+fs>end)break;
        const body=u.subarray(p+hdr,p+hdr+fs);
        if(id==='TIT2'||id==='TT2')out.title=decodeText(body);
        else if(id==='TPE1'||id==='TP1')out.artist=decodeText(body);
        p+=hdr+fs;
      }
    }
  }catch(e){}
  return out;
}
/* ===== end analysis ===== */
