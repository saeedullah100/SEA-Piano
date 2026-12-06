/* Tilefall app: screens, accounts, songs, game engine. Needs analysis.js (beat finder + tag reader) and supabase-js loaded first. */
(function(){
'use strict';
const SB_URL='https://skqhkgizqdvuldcfgyde.supabase.co';
const SB_KEY='sb_publishable_XK3paOJ2AxrpFqtOnqtPjA_BuZTW8fn';
const ROWS=4, LANES=4, LEAD=3;
const W_PERFECT=0.075, W_GOOD=0.15, MISS_AFTER=0.30;
const MAX_SONG_BYTES=30*1024*1024;

const $=id=>document.getElementById(id);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const store={
  get(k,d){try{const v=localStorage.getItem(k);return v?JSON.parse(v):d;}catch(e){return d;}},
  set(k,v){try{localStorage.setItem(k,JSON.stringify(v));}catch(e){}}
};
const sb=(window.supabase&&window.supabase.createClient)
  ?window.supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}}):null;

const S={
  tab:'play', user:null, profile:null,
  songs:[], songsState:'loading', local:[], best:{}, items:{}, rankSong:null, rank:{state:'idle',rows:[]},
  set:Object.assign({sound:true,diff:'normal',vibrate:true,full:true},store.get('tilefall:set',{}))
};
const saveSet=()=>store.set('tilefall:set',S.set);

const ICON={
  gear:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  full:'<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  heart:'<svg class="heart" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>'
};

/* ---------- small helpers ---------- */
let toastTimer=0;
function toast(msg){
  const t=$('toast'); t.textContent=msg; t.hidden=false;
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>{t.hidden=true;},3200);
}
function showLoading(text,pct){
  $('loading').hidden=false; $('loadingText').textContent=text||'Loading';
  const m=$('loadingMeter'); m.hidden=pct==null; if(pct!=null)$('loadingFill').style.width=Math.round(pct*100)+'%';
}
function hideLoading(){$('loading').hidden=true;}
function hashStr(s){let h=2166136261;s=String(s);for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return h>>>0;}
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const fmt=n=>(n||0).toLocaleString('en-US');
function isStandalone(){return (window.matchMedia&&matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches)||navigator.standalone===true;}
function vib(ms){if(S.set.vibrate){try{navigator.vibrate&&navigator.vibrate(ms);}catch(e){}}}

/* ---------- theme ---------- */
const COL={board:'#eaeff0',tile:'#12181b',hi:'#2e3a3f',accent:'#f4b43a',danger:'#e5484d'};
function hexToRgb(h){h=String(h).replace('#','');if(h.length===3)h=h.replace(/./g,'$&$&');return [0,2,4].map(i=>parseInt(h.substr(i,2),16));}
function mixHex(a,b,t){const A=hexToRgb(a),B=hexToRgb(b);return '#'+A.map((v,i)=>Math.round(v+(B[i]-v)*t).toString(16).padStart(2,'0')).join('');}
function applyTheme(d){
  d=d||{ground:'#0c2429',ground2:'#14393f',accent:'#f4b43a',board:'#eaeff0',tile:'#12181b'};
  const r=document.documentElement.style;
  r.setProperty('--ground',d.ground); r.setProperty('--ground2',d.ground2);
  r.setProperty('--accent',d.accent); r.setProperty('--board',d.board); r.setProperty('--tile',d.tile);
  r.setProperty('--tile-hi',mixHex(d.tile,'#ffffff',0.16));
  COL.board=d.board; COL.tile=d.tile; COL.hi=mixHex(d.tile,'#ffffff',0.16); COL.accent=d.accent;
  const m=document.querySelector('meta[name="theme-color"]'); if(m)m.setAttribute('content',d.ground);
  store.set('tilefall:themeData',d);
}
applyTheme(store.get('tilefall:themeData',null));

/* ---------- audio ---------- */
let AC=null, master=null, songGain=null;
function initAudio(){
  try{
    if(!AC){
      const A=window.AudioContext||window.webkitAudioContext; if(!A)return;
      AC=new A();
      const comp=AC.createDynamicsCompressor();
      master=AC.createGain(); songGain=AC.createGain(); songGain.gain.value=0.9;
      songGain.connect(master); master.connect(comp); comp.connect(AC.destination);
    }
    master.gain.value=S.set.sound?0.6:0;
    if(AC.state==='suspended')AC.resume();
  }catch(e){}
}
const NOTE_IDX={C:0,'C#':1,D:2,'D#':3,E:4,F:5,'F#':6,G:7,'G#':8,A:9,'A#':10,B:11};
function freqOf(n){const m=/^([A-G]#?)(\d)$/.exec(n);if(!m)return 440;return 440*Math.pow(2,(NOTE_IDX[m[1]]+12*(+m[2]+1)-69)/12);}
function pianoNote(note,sustain){
  if(!AC||!S.set.sound)return null;
  try{
    const f=freqOf(note), t=AC.currentTime, out=AC.createGain();
    out.connect(master);
    out.gain.setValueAtTime(0.0001,t);
    out.gain.exponentialRampToValueAtTime(1,t+0.005);
    if(sustain)out.gain.exponentialRampToValueAtTime(0.4,t+0.6);
    else out.gain.exponentialRampToValueAtTime(0.0008,t+1.9);
    const oscs=[];
    [[1,0.55,'triangle'],[2,0.22,'sine'],[3,0.1,'sine'],[4,0.05,'sine']].forEach(p=>{
      const o=AC.createOscillator(), g=AC.createGain();
      o.type=p[2]; o.frequency.value=f*p[0]; g.gain.value=p[1];
      o.connect(g); g.connect(out); o.start(t); o.stop(t+(sustain?8:2));
      oscs.push(o);
    });
    return {off(){
      try{
        const n=AC.currentTime, cur=Math.max(out.gain.value,0.0002);
        out.gain.cancelScheduledValues(n); out.gain.setValueAtTime(cur,n);
        out.gain.exponentialRampToValueAtTime(0.0002,n+0.18);
        oscs.forEach(o=>{try{o.stop(n+0.2);}catch(e){}});
      }catch(e){}
    }};
  }catch(e){return null;}
}
function tapTick(strong){
  if(!AC||!S.set.sound)return;
  try{
    const t=AC.currentTime,o=AC.createOscillator(),g=AC.createGain();
    o.type='sine'; o.frequency.setValueAtTime(strong?1500:1100,t); o.frequency.exponentialRampToValueAtTime(strong?700:520,t+0.05);
    g.gain.setValueAtTime(0.22,t); g.gain.exponentialRampToValueAtTime(0.001,t+0.07);
    o.connect(g); g.connect(master); o.start(t); o.stop(t+0.08);
  }catch(e){}
}
function wrongSfx(){
  if(!AC||!S.set.sound)return;
  try{
    const t=AC.currentTime,o=AC.createOscillator(),g=AC.createGain();
    o.type='sawtooth'; o.frequency.setValueAtTime(150,t); o.frequency.exponentialRampToValueAtTime(55,t+0.22);
    g.gain.setValueAtTime(0.28,t); g.gain.exponentialRampToValueAtTime(0.001,t+0.25);
    o.connect(g); g.connect(master); o.start(t); o.stop(t+0.27);
    songGain.gain.cancelScheduledValues(t); songGain.gain.setTargetAtTime(0.3,t,0.01); songGain.gain.setTargetAtTime(0.9,t+0.35,0.08);
  }catch(e){}
}

/* ---------- sound effects, confetti, counters ---------- */
function blip(f,d,type,v,delay,to){
  if(!AC||!S.set.sound||!master)return;
  try{
    const t=AC.currentTime+(delay||0), o=AC.createOscillator(), g=AC.createGain();
    o.type=type||'sine'; o.frequency.setValueAtTime(f,t); if(to)o.frequency.exponentialRampToValueAtTime(to,t+d);
    g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(v||0.15,t+0.008); g.gain.exponentialRampToValueAtTime(0.0001,t+d);
    o.connect(g); g.connect(master); o.start(t); o.stop(t+d+0.03);
  }catch(e){}
}
function sfx(n){
  switch(n){
    case 'tap': blip(900,.05,'sine',.10,0,500);break;
    case 'tab': blip(520,.07,'triangle',.12);blip(780,.09,'triangle',.10,.05);break;
    case 'open': blip(300,.14,'sine',.12,0,640);break;
    case 'close': blip(560,.12,'sine',.10,0,260);break;
    case 'ok': [523,659,784].forEach((f,i)=>blip(f,.16,'triangle',.14,i*.07));break;
    case 'coin': blip(988,.07,'square',.06);blip(1319,.22,'square',.06,.07);break;
    case 'err': blip(180,.2,'sawtooth',.11,0,90);break;
    case 'send': blip(700,.06,'sine',.12,0,1000);break;
    case 'recv': blip(880,.1,'triangle',.14);blip(1175,.16,'triangle',.12,.09);break;
    case 'friend': [659,784,988,1319].forEach((f,i)=>blip(f,.18,'triangle',.12,i*.06));break;
    case 'revive': blip(220,.5,'sawtooth',.07,0,880);[523,659,784,1047].forEach((f,i)=>blip(f,.2,'triangle',.12,.25+i*.07));break;
    case 'lap': [523,659,784,1047,1319].forEach((f,i)=>blip(f,.2,'triangle',.14,i*.07));break;
    case 'over': [392,330,262,196].forEach((f,i)=>blip(f,.28,'triangle',.14,i*.14));break;
    case 'best': [523,659,784,1047,784,1047,1319].forEach((f,i)=>blip(f,.18,'triangle',.15,i*.08));break;
    case 'count': blip(660,.1,'sine',.14);break;
    case 'go': blip(990,.25,'sine',.16);break;
  }
}
const reduceMotion=()=>!!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches);
function confetti(x,y,n){
  if(reduceMotion())return;
  const cols=['#f4b43a','#ff7a3d','#5dd39e','#7ea6ff','#ff8fb8','#ffffff'];
  for(let i=0;i<(n||28);i++){
    const s=document.createElement('span'); s.className='cf';
    s.style.left=x+'px'; s.style.top=y+'px'; s.style.background=cols[i%cols.length];
    document.body.appendChild(s);
    const a=Math.random()*Math.PI*2, d=60+Math.random()*170;
    const an=s.animate([{transform:'translate(0,0) rotate(0deg)',opacity:1},{transform:'translate('+Math.cos(a)*d+'px,'+(Math.sin(a)*d+90)+'px) rotate('+Math.random()*540+'deg)',opacity:0}],{duration:900+Math.random()*500,easing:'cubic-bezier(.2,.7,.3,1)'});
    an.onfinish=()=>s.remove();
  }
}
function countUp(el,to,ms){
  if(!el)return;
  if(reduceMotion()||to<=0){el.textContent=fmt(to);return;}
  const t0=performance.now();
  const step=now=>{const k=Math.min(1,(now-t0)/ms), e=1-Math.pow(1-k,3);el.textContent=fmt(Math.round(to*e));if(k<1)requestAnimationFrame(step);};
  requestAnimationFrame(step);
}
function chipsHTML(){
  if(!S.profile)return '';
  return '<div class="coins"><i></i><b>'+fmt(S.profile.coins)+'</b></div><div class="coins rv"><svg viewBox="0 0 24 24" class="rvi"><path d="M12 21l-1.4-1.3C5.4 15.4 2 12.3 2 8.5 2 5.4 4.4 3 7.5 3c1.7 0 3.4.8 4.5 2.1C13.1 3.8 14.8 3 16.5 3 19.6 3 22 5.4 22 8.5c0 3.8-3.4 6.9-8.6 11.2L12 21z"/><path d="M12 8v6M9 11h6"/></svg><b>'+fmt(S.profile.revives||0)+'</b></div>';
}
let lastChips='';
function updateChips(){
  const h=chipsHTML();
  document.querySelectorAll('.cslot').forEach(e=>{e.innerHTML=h;});
  if(lastChips&&h!==lastChips&&!reduceMotion())document.querySelectorAll('.cslot .coins').forEach(e=>e.animate([{transform:'scale(1)'},{transform:'scale(1.14)'},{transform:'scale(1)'}],{duration:380,easing:'ease-out'}));
  lastChips=h;
}
function setBadge(tab,on){const b=document.querySelector('.tab[data-tab="'+tab+'"] .dot');if(b)b.hidden=!on;}

/* ---------- songs ---------- */
const MELODY_SEQ={
  ode:'E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4 D4 D4 E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4 C4 C4',
  twinkle:'C4 C4 G4 G4 A4 A4 G4 F4 F4 E4 E4 D4 D4 C4 G4 G4 F4 F4 E4 E4 D4 G4 G4 F4 F4 E4 E4 D4 C4 C4 G4 G4 A4 A4 G4 F4 F4 E4 E4 D4 D4 C4',
  elise:'E5 D#5 E5 D#5 E5 B4 D5 C5 A4 C4 E4 A4 B4 E4 G#4 B4 C5 E4 E5 D#5 E5 D#5 E5 B4 D5 C5 A4 C4 E4 A4 B4 E4 C5 B4 A4',
  canon:'F#5 E5 D5 C#5 B4 A4 B4 C#5 D5 C#5 B4 A4 G4 F#4 G4 E4 F#5 E5 D5 C#5 B4 A4 B4 C#5',
  improv:null
};
const MELODIES=[
  {kind:'melody',id:'m_ode',key:'ode',title:'Ode to Joy',artist:'Beethoven',difficulty:1},
  {kind:'melody',id:'m_twinkle',key:'twinkle',title:'Twinkle Twinkle',artist:'Traditional',difficulty:1},
  {kind:'melody',id:'m_elise',key:'elise',title:'Für Elise',artist:'Beethoven',difficulty:2},
  {kind:'melody',id:'m_canon',key:'canon',title:'Canon in D',artist:'Pachelbel',difficulty:2},
  {kind:'melody',id:'m_improv',key:'improv',title:'Improv',artist:'Random notes every time',difficulty:1}
];
const MELODY_BPM={chill:84,normal:100,hard:118};
const PENTA=['C4','D4','E4','G4','A4','C5','D5','E5','G5'];
const DIFF_TEXT={
  chill:'Fewer tiles, no double taps. A relaxed way in.',
  normal:'A tile on every beat, with long tiles, double taps and bouncing tiles.',
  hard:'Adds quick off-beat tiles on the strong hits.'
};
const allSongs=()=>S.songs.concat(S.local,MELODIES);
const findSong=key=>allSongs().find(s=>s.kind+':'+s.id===key);

function normDb(r){return {kind:'db',id:r.id,title:r.title,artist:r.artist||'',bpm:r.bpm,duration:r.duration,audio:r.audio_url,cover:r.cover_url,difficulty:r.difficulty||1,created:r.created_at,fileName:(r.audio_url||'').split('/').pop()};}
async function loadSongs(){
  if(!sb){S.songsState='error';renderPlay();return;}
  try{
    const {data,error}=await sb.from('songs').select('id,title,artist,bpm,duration,audio_url,cover_url,difficulty,created_at').eq('active',true).order('created_at',{ascending:false});
    if(error)throw error;
    S.songs=(data||[]).map(normDb); S.songsState='ok';
  }catch(e){S.songsState=S.songs.length?'ok':'error';}
  renderPlay(); if(S.tab==='ranks')renderRanks();
}
async function loadBest(){
  if(!sb||!S.user){S.best={};return;}
  try{
    const {data}=await sb.from('best_scores').select('song_id,diff,score,laps').eq('user_id',S.user.id);
    S.best={}; (data||[]).forEach(r=>{S.best[r.song_id+'|'+r.diff]=r; if(!S.best[r.song_id]||r.score>S.best[r.song_id].score)S.best[r.song_id]=r;});
  }catch(e){}
  renderPlay();
}

/* local songs kept on this device (IndexedDB) */
function idbOpen(){return new Promise((res,rej)=>{try{const r=indexedDB.open('tilefall',1);r.onupgradeneeded=()=>r.result.createObjectStore('songs',{keyPath:'id'});r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);}catch(e){rej(e);}});}
async function idbAll(){const db=await idbOpen();return new Promise((res,rej)=>{const q=db.transaction('songs').objectStore('songs').getAll();q.onsuccess=()=>res(q.result||[]);q.onerror=()=>rej(q.error);});}
async function idbPut(v){const db=await idbOpen();return new Promise((res,rej)=>{const tx=db.transaction('songs','readwrite');tx.objectStore('songs').put(v);tx.oncomplete=()=>res();tx.onerror=()=>rej(tx.error);});}
async function idbDel(id){const db=await idbOpen();return new Promise((res,rej)=>{const tx=db.transaction('songs','readwrite');tx.objectStore('songs').delete(id);tx.oncomplete=()=>res();tx.onerror=()=>rej(tx.error);});}
async function loadLocal(){
  try{S.local=(await idbAll()).map(r=>Object.assign({kind:'local',cover:null,difficulty:2},r)).sort((a,b)=>b.created-a.created);}catch(e){S.local=[];}
  renderPlay();
}

/* ---------- analysing a picked file ---------- */
const nameFromFile=n=>n.replace(/\.[^.]+$/,'').replace(/^[0-9a-f]{8}-/,'').replace(/[_]+/g,' ').trim();
async function analyzeFile(file){
  showLoading('Reading the file',0.02);
  initAudio();
  if(!AC)throw new Error('This browser cannot play audio.');
  const buf=await file.arrayBuffer();
  const tags=readTags(buf);
  const dec=await AC.decodeAudioData(buf.slice(0));
  showLoading('Finding the beats',0.1);
  const sr=22050, off=new OfflineAudioContext(1,Math.ceil(dec.duration*sr),sr);
  const src=off.createBufferSource(); src.buffer=dec; src.connect(off.destination); src.start();
  const rendered=await off.startRendering();
  const r=await analyzePCM(rendered.getChannelData(0),sr,p=>showLoading('Finding the beats',0.1+0.9*p));
  hideLoading();
  return {title:tags.title||nameFromFile(file.name),artist:tags.artist||'',bpm:Math.round(r.bpm*10)/10,duration:dec.duration,
    beats:r.beats.map(b=>[+b[0].toFixed(3),+b[1].toFixed(2),b[2]])};
}

/* ---------- accounts ---------- */
async function signUp(u,pw,dn){
  const r=await fetch(SB_URL+'/functions/v1/signup',{method:'POST',headers:{'Content-Type':'application/json',apikey:SB_KEY},body:JSON.stringify({username:u,password:pw,display_name:dn})});
  const j=await r.json().catch(()=>({}));
  if(!r.ok||!j.ok)throw new Error(j.error||'Could not create the account.');
  return j.email;
}
async function signIn(u,pw,email){
  const list=email?[email]:[u+'@tilefall.invalid',u+'@example.com'];
  let lastErr=null;
  for(const em of list){
    const {data,error}=await sb.auth.signInWithPassword({email:em,password:pw});
    if(!error)return data;
    lastErr=error;
    if(!/invalid login/i.test(error.message||''))break;
  }
  throw new Error(/invalid login/i.test(lastErr&&lastErr.message||'')?'Wrong username or password.':'Could not sign in. Check your connection.');
}
async function refreshProfile(){
  if(!sb||!S.user){S.profile=null;return;}
  try{
    const {data}=await sb.from('profiles').select('*').eq('id',S.user.id).single();
    S.profile=data||null;
  }catch(e){}
  applyProfileTheme();
}
async function loadItems(){
  if(!sb||!S.user)return;
  try{
    const {data}=await sb.from('shop_items').select('*');
    S.items={}; (data||[]).forEach(i=>{S.items[i.id]=i;});
  }catch(e){}
  applyProfileTheme();
}
function applyProfileTheme(){
  if(S.profile&&S.items[S.profile.theme])applyTheme(S.items[S.profile.theme].data);
}
async function afterSignIn(){
  await Promise.all([refreshProfile(),loadItems(),loadBest()]);
  renderAll(); updateChips();
  HOOKS.in.forEach(f=>{try{f();}catch(e){}});
}
if(sb){
  sb.auth.onAuthStateChange((ev,session)=>{
    setTimeout(()=>{
      const prev=S.user&&S.user.id;
      S.user=session?session.user:null;
      if(S.user){ if(prev!==S.user.id)afterSignIn(); }
      else{S.profile=null;S.best={};renderAll();updateChips();HOOKS.out.forEach(f=>{try{f();}catch(e){}});}
    },0);
  });
}
async function doSignOut(){
  try{await sb.auth.signOut();}catch(e){}
  S.user=null;S.profile=null;S.best={};applyTheme(null);renderAll();updateChips();HOOKS.out.forEach(f=>{try{f();}catch(e){}});toast('Signed out');
}

/* ---------- sheets ---------- */
let sheetClose=null;
function openSheet(html,mount,cls,onClose){
  const sh=$('sheet'), was=!$('sheetWrap').hidden;
  if(sheetClose){const f=sheetClose;sheetClose=null;try{f();}catch(e){}}
  sheetClose=onClose||null;
  sh.className='sheet'+(cls?' '+cls:''); sh.innerHTML=html; $('sheetWrap').hidden=false; sh.scrollTop=0;
  if(!was)sfx('open');
  if(mount)mount(sh);
}
function closeSheet(){
  if($('sheetWrap').hidden)return;
  $('sheetWrap').hidden=true;$('sheet').innerHTML='';$('sheet').className='sheet';
  if(sheetClose){const f=sheetClose;sheetClose=null;try{f();}catch(e){}}
  sfx('close');
}
$('sheetBack').addEventListener('click',closeSheet);

function openAuth(mode){
  if(!sb){toast('Accounts need an internet connection.');return;}
  mode=mode||'in';
  const up=mode==='up';
  openSheet(`
    <h2>${up?'Create account':'Sign in'}</h2>
    <p class="hint" style="margin:6px 0 16px">${up?'No email needed. Pick a username and a password you will remember.':'Use the username and password you signed up with.'}</p>
    <div class="field"><div class="label">Username</div><input type="text" id="aUser" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="16" placeholder="3 to 16 letters or numbers"></div>
    ${up?'<div class="field"><div class="label">Display name</div><input type="text" id="aName" maxlength="24" placeholder="What friends will see"></div>':''}
    <div class="field"><div class="label">Password</div><input type="password" id="aPass" autocomplete="${up?'new-password':'current-password'}" placeholder="At least 6 characters"></div>
    <p class="err" id="aErr" hidden></p>
    <div class="btns">
      <button class="btn primary" id="aGo">${up?'Create account':'Sign in'}</button>
      <button class="btn ghost" id="aSwap">${up?'I already have an account':'Create a new account'}</button>
    </div>`,
  sh=>{
    const err=m=>{const e=sh.querySelector('#aErr');e.textContent=m;e.hidden=!m;};
    sh.querySelector('#aSwap').onclick=()=>openAuth(up?'in':'up');
    const go=sh.querySelector('#aGo');
    const submit=async()=>{
      const u=sh.querySelector('#aUser').value.trim().toLowerCase(), pw=sh.querySelector('#aPass').value;
      const dn=up?sh.querySelector('#aName').value.trim():'';
      if(!/^[a-z0-9_]{3,16}$/.test(u))return err('Username needs 3 to 16 letters, numbers or underscores.');
      if(pw.length<6)return err('Password needs at least 6 characters.');
      err(''); go.disabled=true; go.textContent='One moment';
      try{
        let email=null;
        if(up)email=await signUp(u,pw,dn);
        await signIn(u,pw,email);
        closeSheet(); sfx('ok');toast(up?'Welcome to SEA Piano':'Signed in');
      }catch(e){err(e.message||'Something went wrong.');go.disabled=false;go.textContent=up?'Create account':'Sign in';}
    };
    go.onclick=submit;
    sh.querySelectorAll('input').forEach(i=>i.addEventListener('keydown',e=>{if(e.key==='Enter')submit();}));
  });
}

/* ---------- covers and avatars ---------- */
function coverHTML(s,big){
  const h=hashStr(s.id+s.title)%360, ini=esc((s.title||'?').trim().charAt(0).toUpperCase());
  const bg=`background:linear-gradient(135deg,hsl(${h},52%,40%),hsl(${(h+45)%360},58%,22%))`;
  const img=s.cover?`<img src="${esc(s.cover)}" alt="" loading="lazy" onerror="this.remove()">`:'';
  return `<span class="cover${big?' lg':''}" style="${bg}"><b>${ini}</b>${img}</span>`;
}
function avatar(p,size){
  const it=p&&p.frame&&S.items[p.frame], ring=it&&it.data&&it.data.ring;
  const ini=esc(((p&&(p.display_name||p.username))||'?').trim().charAt(0).toUpperCase());
  return `<span class="av" style="--s:${size}px;${ring?'background:'+ring:''}"><span class="av-in">${ini}</span></span>`;
}
function decorBits(p){
  let h='';
  const b=p&&p.badge&&S.items[p.badge]; if(b&&b.data&&b.data.glyph)h+=`<span class="glyph" title="${esc(b.name)}">${esc(b.data.glyph)}</span>`;
  const t=p&&p.title&&S.items[p.title]; if(t)h+=`<span class="ttl">${esc(t.name)}</span>`;
  return h;
}
const pips=n=>'<span class="pips">'+[1,2,3,4,5].map(i=>`<i class="${i<=n?'on':''}"></i>`).join('')+'</span>';

/* ---------- screens ---------- */
function songRow(s){
  const best=s.kind==='db'&&S.best[s.id];
  const sub=s.kind==='melody'?esc(s.artist):esc([s.artist,s.bpm?Math.round(s.bpm)+' BPM':''].filter(Boolean).join(' · '));
  const right=best?`${fmt(best.score)}<small>best</small>`:pips(s.difficulty||1);
  return `<button class="row" data-song="${esc(s.kind+':'+s.id)}">${coverHTML(s)}<span class="txt"><span class="t" style="display:block">${esc(s.title)}</span><span class="s" style="display:block">${sub}</span></span><span class="r">${right}</span></button>`;
}
function renderPlay(){
  const el=$('screen-play');
  let h=`<div class="wrap"><div class="bar"><h1>SEA Piano</h1><div class="bar-r"><span class="cslot">${chipsHTML()}</span><button class="icon-btn" id="bFull" aria-label="Full screen">${ICON.full}</button><button class="icon-btn" id="bSet" aria-label="Settings">${ICON.gear}</button></div></div><div class="scroll">`;
  h+='<button class="row add" id="bAdd">+ Add a song from this device</button><div class="label">Songs</div>';
  if(S.songsState==='loading')h+='<div class="empty">Loading songs</div>';
  else if(S.songsState==='error')h+='<div class="empty">Could not load the song list. <button class="chip" id="bRetry">Try again</button></div>';
  else if(!S.songs.length)h+='<div class="empty">No songs have been added yet. Try a practice melody below, or add one of your own.</div>';
  else h+=S.songs.map(songRow).join('');
  if(S.local.length)h+='<div class="label">On this device</div>'+S.local.map(songRow).join('');
  h+='<div class="label">Practice melodies</div>'+MELODIES.map(songRow).join('');
  h+='</div></div>';
  const sc=el.querySelector('.scroll'), top=sc?sc.scrollTop:0;
  if(el._h===h)return; el._h=h; el.innerHTML=h;
  const n=el.querySelector('.scroll'); if(n)n.scrollTop=top;
}
$('screen-play').addEventListener('click',e=>{
  const row=e.target.closest('[data-song]');
  if(row){const s=findSong(row.dataset.song);if(s)openReady(s);return;}
  const id=e.target.closest('button')&&e.target.closest('button').id;
  if(id==='bAdd'){S.pickMode='local';$('filePick').value='';$('filePick').click();}
  else if(id==='bSet')openSettings();
  else if(id==='bFull')toggleFullscreen();
  else if(id==='bRetry'){S.songsState='loading';renderPlay();loadSongs();}
});

function openReady(s){
  const diff=S.set.diff;
  const best=s.kind==='db'&&S.best[s.id];
  openSheet(`
    <div class="head">${coverHTML(s,true)}<div style="min-width:0"><h2>${esc(s.title)}</h2><p class="hint" style="margin:4px 0 6px">${esc(s.artist||'')}${s.bpm?(s.artist?' · ':'')+Math.round(s.bpm)+' BPM':''}</p>${best?`<p class="hint">Your best: ${fmt(best.score)} · lap ${best.laps}</p>`:''}</div></div>
    <div class="field"><div class="label">Difficulty</div>
      <div class="seg" id="segDiff"><button data-v="chill">Chill</button><button data-v="normal">Normal</button><button data-v="hard">Hard</button></div>
      <p class="hint" id="diffText"></p></div>
    ${s.kind==='db'&&S.user?'<div id="fsBox" class="fs-box"></div>':''}
    <p class="hint" style="margin-bottom:14px">Clear the song and it comes back faster. Keep going until you run out of lives.</p>
    <div class="btns"><button class="btn primary" id="bGo">Play</button>${s.kind==='local'?'<button class="btn danger" id="bDel">Remove from this device</button>':''}</div>`,
  sh=>{
    const paint=()=>{sh.querySelectorAll('#segDiff button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.v===S.set.diff)));sh.querySelector('#diffText').textContent=DIFF_TEXT[S.set.diff];};
    sh.querySelector('#segDiff').onclick=e=>{const b=e.target.closest('button');if(!b)return;S.set.diff=b.dataset.v;saveSet();paint();};
    paint();
    if(s.kind==='db'&&S.user&&sb){
      const box=sh.querySelector('#fsBox');
      const nm={chill:'Chill',normal:'Normal',hard:'Hard'};
      sb.rpc('friends_song_scores',{p_song:s.id}).then(r=>{
        if(!box||!box.isConnected)return;
        const rows=(r&&r.data)||[];
        box.innerHTML='<div class="label">Scores by difficulty</div>'+['chill','normal','hard'].map(d=>{
          const mine=S.best[s.id+'|'+d];
          const all=rows.filter(x=>x.diff===d).map(x=>({n:x.display_name,sc:x.score,l:x.laps,u:x.user_id}));
          if(mine)all.push({n:'You',sc:mine.score,l:mine.laps,me:1});
          all.sort((p,q)=>q.sc-p.sc);
          const list=all.length?all.slice(0,3).map((x,i)=>`<span class="fs-r${x.me?' me':''}"><b>${i+1}</b><span class="fs-n">${esc(x.n)}</span><span class="fs-s">${fmt(x.sc)}</span></span>`).join(''):'<span class="fs-none">No scores yet</span>';
          return `<div class="fs-d"><span class="fs-t">${nm[d]}</span><div class="fs-l">${list}</div></div>`;
        }).join('');
      },()=>{});
    }
    sh.querySelector('#bGo').onclick=()=>launch(s,S.set.diff);
    const d=sh.querySelector('#bDel');
    if(d){let armed=false;d.onclick=async()=>{if(!armed){armed=true;d.textContent='Tap again to remove';return;}try{await idbDel(s.id);}catch(e){}closeSheet();loadLocal();toast('Removed');};}
  });
}

function openSettings(){
  openSheet(`
    <h2 style="margin-bottom:14px">Settings</h2>
    <button class="toggle" data-k="sound" role="switch">Sound<i></i></button>
    <button class="toggle" data-k="vibrate" role="switch">Vibration on mistakes<i></i></button>
    <button class="toggle" data-k="full" role="switch">Go full screen when a song starts<i></i></button>
    <p class="hint" style="margin:10px 0 0">On iPhone, full screen only works from the home screen: tap Share, then Add to Home Screen. On Android, Chrome's menu has Install app.</p>`,
  sh=>{
    const paint=()=>sh.querySelectorAll('.toggle').forEach(b=>b.setAttribute('aria-checked',String(!!S.set[b.dataset.k])));
    sh.querySelectorAll('.toggle').forEach(b=>b.onclick=()=>{S.set[b.dataset.k]=!S.set[b.dataset.k];saveSet();if(b.dataset.k==='sound'&&master)master.gain.value=S.set.sound?0.6:0;paint();});
    paint();
  });
}

function renderRanks(){
  const el=$('screen-ranks');
  let h='<div class="wrap"><div class="bar"><h1>Ranks</h1></div><div class="scroll">';
  if(!S.user){
    h+=`<div class="card"><h3>See where you stand</h3><p>Sign in to compare scores with everyone on each song.</p><button class="btn primary" id="rIn" style="font-size:16px;padding:12px">Sign in or create account</button></div>`;
  }else if(!S.songs.length){
    h+='<div class="empty">No songs yet, so there are no rankings.</div>';
  }else{
    const fr=S.rankFilter==='friends'?(window.TF.friendIds?window.TF.friendIds():new Set()):null;
    const rows=S.rank.rows.filter(r=>!fr||fr.has(r.user_id)||r.user_id===S.user.id);
    h+='<div class="seg" id="rSeg" style="margin-bottom:10px"><button data-v="all" aria-pressed="'+(S.rankFilter!=='friends')+'">Everyone</button><button data-v="friends" aria-pressed="'+(S.rankFilter==='friends')+'">Friends</button></div>';
    h+='<div class="seg" id="rDiff" style="margin-bottom:10px">'+['chill','normal','hard'].map(d=>`<button data-d="${d}" aria-pressed="${(S.rankDiff||S.set.diff)===d}">${d[0].toUpperCase()+d.slice(1)}</button>`).join('')+'</div>';
    h+='<div class="chips" id="rChips">'+S.songs.map(s=>`<button class="chip" data-id="${esc(s.id)}" aria-pressed="${s.id===S.rankSong}">${esc(s.title)}</button>`).join('')+'</div><div style="height:10px"></div>';
    if(S.rank.state==='loading')h+='<div class="empty">Loading</div>';
    else if(S.rank.state==='error')h+='<div class="empty">Could not load the rankings.</div>';
    else if(!rows.length)h+='<div class="empty">'+(fr?'None of your friends have a score on this song yet.':'Nobody has a score on this song yet. Be the first.')+'</div>';
    else h+='<div class="stagger">'+rows.map(r=>{
      const me=S.user&&r.user_id===S.user.id;
      return `<button class="row${me?' me':''}${r.rank==1?' top1':''}" data-uid="${esc(r.user_id)}"><span class="rank-n">${r.rank}</span>${avatar(r,40)}<span class="txt"><span class="t" style="display:block">${esc(r.display_name)}${me?' (you)':''}</span><span class="s" style="display:flex;gap:6px;align-items:center">${decorBits(r)||'@'+esc(r.username)}</span></span><span class="r">${fmt(r.score)}<small>lap ${r.laps}</small></span></button>`;
    }).join('')+'</div>';
  }
  h+='</div></div>';
  const sc=el.querySelector('.scroll'), top=sc?sc.scrollTop:0;
  if(el._h===h)return; el._h=h; el.innerHTML=h;
  const n=el.querySelector('.scroll'); if(n)n.scrollTop=top;
}
async function loadRank(){
  if(!sb||!S.user||!S.rankSong)return;
  S.rank={state:'loading',rows:[]}; renderRanks();
  try{
    const {data,error}=await sb.rpc('leaderboard',{p_song:S.rankSong,p_diff:S.rankDiff||S.set.diff,p_limit:100});
    if(error)throw error;
    S.rank={state:'ok',rows:data||[]};
  }catch(e){S.rank={state:'error',rows:[]};}
  renderRanks();
}
$('screen-ranks').addEventListener('click',e=>{
  if(e.target.closest('#rIn')){openAuth('in');return;}
  const dd=e.target.closest('#rDiff button'); if(dd){S.rankDiff=dd.dataset.d;loadRank();return;}
  const c=e.target.closest('#rChips .chip'); if(c){S.rankSong=c.dataset.id;loadRank();return;}
  const sg=e.target.closest('#rSeg button'); if(sg){S.rankFilter=sg.dataset.v;renderRanks();return;}
  const u=e.target.closest('[data-uid]'); if(u&&window.TF.viewProfile)window.TF.viewProfile(u.dataset.uid);
});

function renderMe(){
  const el=$('screen-me');
  let h='<div class="wrap"><div class="bar"><h1>Me</h1></div><div class="scroll">';
  if(!S.user||!S.profile){
    h+=`<div class="card"><h3>Your account</h3><p>Sign in to save scores, climb the ranks and keep your progress on every device.</p><div class="btns"><button class="btn primary" id="mIn" style="font-size:16px;padding:12px">Sign in</button><button class="btn ghost" id="mUp">Create account</button></div></div>`;
  }else{
    const p=S.profile, ban=p.banner&&S.items[p.banner];
    h+=`<div class="profile"><div class="ban" style="${ban&&ban.data.bg?'background:'+ban.data.bg:''}"></div><div class="body">${avatar(p,72)}<div class="who"><div class="nm">${esc(p.display_name)}</div><div class="un">@${esc(p.username)}</div><div style="display:flex;gap:6px;align-items:center;margin-top:6px">${decorBits(p)}</div></div></div></div>`;
    h+=`<dl class="stats three" style="margin-bottom:12px"><div><dt>Coins</dt><dd>${fmt(p.coins)}</dd></div><div><dt>Revives</dt><dd>${fmt(p.revives||0)}</dd></div><div><dt>Ranked</dt><dd>${Object.keys(S.best).filter(k=>k.indexOf('|')<0).length}</dd></div></dl>`;
    if(p.is_admin){
      h+=`<div class="label">Admin</div><div class="card"><h3>Songs</h3><p>Upload a track and the tiles are placed on its beats automatically. Only upload music you own or have permission to share.</p><div class="btns"><button class="btn primary" id="mUpload" style="font-size:16px;padding:12px">Upload a song</button><button class="btn ghost" id="mManage">Manage songs</button></div></div>`;
    }
  }
  h+='<div class="label">App</div><div class="btns">'+(S.user?'<button class="btn ghost" id="mName">Edit display name</button>':'')+'<button class="btn ghost" id="mSet">Settings</button>'+(S.user&&S.profile&&!S.profile.is_admin?'<button class="btn ghost" id="mCode">I have an admin code</button>':'')+(S.user?'<button class="btn ghost" id="mOut">Sign out</button>':'')+'</div>';
  h+='</div></div>';
  if(el._h===h)return; el._h=h; el.innerHTML=h;
}
$('screen-me').addEventListener('click',e=>{
  const id=e.target.closest('button')&&e.target.closest('button').id;
  if(id==='mIn')openAuth('in'); else if(id==='mUp')openAuth('up');
  else if(id==='mSet')openSettings(); else if(id==='mOut')doSignOut();
  else if(id==='mUpload'){S.pickMode='admin';$('filePick').value='';$('filePick').click();}
  else if(id==='mManage')openManage();
  else if(id==='mName')openName();
  else if(id==='mCode')openCode();
});
function openName(){
  openSheet(`<h2 style="margin-bottom:14px">Display name</h2>
    <div class="field"><div class="label">What friends see</div><input type="text" id="nName" maxlength="24" value="${esc(S.profile?S.profile.display_name:'')}"></div>
    <p class="err" id="nErr" hidden></p>
    <div class="btns"><button class="btn primary" id="nGo">Save</button></div>`,
  sh=>{
    const go=sh.querySelector('#nGo'), err=sh.querySelector('#nErr');
    const save=async()=>{
      const v=sh.querySelector('#nName').value.trim();
      if(!v){err.textContent='Add a name.';err.hidden=false;return;}
      go.disabled=true;
      const r=await sb.from('profiles').update({display_name:v}).eq('id',S.user.id);
      if(r.error){err.textContent='Could not save that. Try again.';err.hidden=false;go.disabled=false;sfx('err');return;}
      await refreshProfile(); renderAll(); closeSheet(); sfx('ok'); toast('Name saved');
    };
    go.onclick=save; sh.querySelector('#nName').addEventListener('keydown',e=>{if(e.key==='Enter')save();});
  });
}
function openCode(){
  openSheet(`<h2>Admin code</h2><p class="hint" style="margin:6px 0 16px">Enter the one-time code you were given.</p>
    <div class="field"><div class="label">Code</div><input type="text" id="cCode" autocapitalize="none" autocomplete="off" spellcheck="false"></div>
    <p class="err" id="cErr" hidden></p>
    <div class="btns"><button class="btn primary" id="cGo">Unlock admin</button></div>`,
  sh=>{
    const go=sh.querySelector('#cGo'), err=sh.querySelector('#cErr');
    const run=async()=>{
      go.disabled=true; err.hidden=true;
      const r=await sb.rpc('claim_admin',{p_code:sh.querySelector('#cCode').value.trim()});
      if(r.error||r.data!==true){err.textContent='That code did not work.';err.hidden=false;go.disabled=false;sfx('err');return;}
      await refreshProfile(); renderAll(); closeSheet(); sfx('best'); toast('Admin tools unlocked in the Me tab');
    };
    go.onclick=run; sh.querySelector('#cCode').addEventListener('keydown',e=>{if(e.key==='Enter')run();});
  });
}

const TABS=['play','friends','quests','shop','ranks','me'];
const HOOKS={in:[],out:[]};
const SCREENS={};
function renderAll(){renderPlay();renderRanks();renderMe();for(const k in SCREENS){const s=SCREENS[k];if(s.render)s.render();}}
function setTab(t){
  const prev=S.tab; S.tab=t;
  TABS.forEach(k=>{
    const el=$('screen-'+k); if(!el)return;
    el.hidden=k!==t;
    if(k===t&&prev!==t&&!reduceMotion()){el.classList.remove('enter');void el.offsetWidth;el.classList.add('enter');clearTimeout(el._et);el._et=setTimeout(()=>el.classList.remove('enter'),700);}
  });
  document.querySelectorAll('.tab').forEach(b=>{if(b.dataset.tab===t)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
  if(t==='ranks'){
    if(!S.rankSong&&S.songs.length)S.rankSong=S.songs[0].id;
    renderRanks(); if(S.user&&S.rankSong)loadRank();
  }
  if(t==='me'){renderMe();if(S.user)refreshProfile().then(()=>{renderMe();updateChips();});}
  if(t==='play'&&S.user)refreshProfile().then(()=>{updateChips();});
  const sc=SCREENS[t]; if(sc&&sc.onShow)sc.onShow();
}
document.querySelectorAll('.tab').forEach(b=>b.addEventListener('click',()=>setTab(b.dataset.tab)));

/* ---------- picking a file ---------- */
$('filePick').addEventListener('change',async e=>{
  const f=e.target.files&&e.target.files[0]; if(!f)return;
  const mode=S.pickMode;
  if(mode==='admin'&&f.size>MAX_SONG_BYTES){toast('That file is over 30 MB. Use a smaller version.');return;}
  let info;
  try{info=await analyzeFile(f);}catch(err){hideLoading();toast('Could not read that file. Try an MP3 or M4A.');return;}
  if(mode==='admin')openUploadForm(f,info);
  else{
    const rec={id:'l'+Date.now().toString(36),title:info.title,artist:info.artist,bpm:info.bpm,duration:info.duration,beats:info.beats,blob:f,created:Date.now()};
    try{await idbPut(rec);}catch(err){toast('Could not save it on this device.');return;}
    await loadLocal(); toast('Added '+info.title);
  }
});

/* ---------- admin: upload and manage ---------- */
function extType(name,type){
  if(type&&/^audio\//.test(type))return type;
  const e=(name.split('.').pop()||'').toLowerCase();
  return {mp3:'audio/mpeg',m4a:'audio/mp4',wav:'audio/wav',ogg:'audio/ogg',aac:'audio/aac'}[e]||'audio/mpeg';
}
function resizeImage(file,max){
  return new Promise((res,rej)=>{
    const img=new Image(), url=URL.createObjectURL(file);
    img.onload=()=>{
      const k=Math.min(1,max/Math.max(img.width,img.height)), c=document.createElement('canvas');
      c.width=Math.round(img.width*k); c.height=Math.round(img.height*k);
      c.getContext('2d').drawImage(img,0,0,c.width,c.height);
      URL.revokeObjectURL(url);
      c.toBlob(b=>b?res(b):rej(new Error('image')),'image/jpeg',0.86);
    };
    img.onerror=()=>{URL.revokeObjectURL(url);rej(new Error('image'));};
    img.src=url;
  });
}
function openUploadForm(file,info){
  let coverFile=null, diff=2;
  openSheet(`
    <h2>New song</h2>
    <p class="hint" style="margin:6px 0 16px">${Math.round(info.bpm)} BPM, ${info.beats.length} beats found. Check the name, then upload.</p>
    <div class="field"><div class="label">Title</div><input type="text" id="uTitle" maxlength="80" value="${esc(info.title)}"></div>
    <div class="field"><div class="label">Artist</div><input type="text" id="uArtist" maxlength="80" value="${esc(info.artist)}"></div>
    <div class="field"><div class="label">Difficulty label</div><div class="seg" id="uDiff">${[1,2,3,4,5].map(n=>`<button data-v="${n}">${n}</button>`).join('')}</div></div>
    <div class="field"><div class="label">Cover image</div><button class="btn ghost" id="uCover">Choose a cover (optional)</button></div>
    <p class="err" id="uErr" hidden></p>
    <div class="btns"><button class="btn primary" id="uGo">Upload</button><button class="btn ghost" id="uCancel">Cancel</button></div>`,
  sh=>{
    const paint=()=>sh.querySelectorAll('#uDiff button').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.v===diff)));
    sh.querySelector('#uDiff').onclick=e=>{const b=e.target.closest('button');if(b){diff=+b.dataset.v;paint();}};
    paint();
    sh.querySelector('#uCancel').onclick=closeSheet;
    sh.querySelector('#uCover').onclick=()=>{$('coverPick').value='';$('coverPick').onchange=ev=>{const f=ev.target.files&&ev.target.files[0];if(f){coverFile=f;sh.querySelector('#uCover').textContent='Cover: '+f.name;}};$('coverPick').click();};
    const err=m=>{const e=sh.querySelector('#uErr');e.textContent=m;e.hidden=!m;};
    sh.querySelector('#uGo').onclick=async()=>{
      const title=sh.querySelector('#uTitle').value.trim(), artist=sh.querySelector('#uArtist').value.trim();
      if(!title)return err('Add a title.');
      err('');
      try{
        showLoading('Uploading song',0.1);
        const ext=(file.name.split('.').pop()||'mp3').toLowerCase().replace(/[^a-z0-9]/g,'')||'mp3';
        const base=(crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random().toString(36).slice(2));
        const up=await sb.storage.from('songs').upload(base+'.'+ext,file,{contentType:extType(file.name,file.type),upsert:false});
        if(up.error)throw up.error;
        const audioUrl=sb.storage.from('songs').getPublicUrl(base+'.'+ext).data.publicUrl;
        let coverUrl=null;
        if(coverFile){
          showLoading('Uploading cover',0.7);
          const blob=await resizeImage(coverFile,700);
          const cu=await sb.storage.from('covers').upload(base+'.jpg',blob,{contentType:'image/jpeg',upsert:false});
          if(cu.error)throw cu.error;
          coverUrl=sb.storage.from('covers').getPublicUrl(base+'.jpg').data.publicUrl;
        }
        showLoading('Saving',0.9);
        const ins=await sb.from('songs').insert({title:title,artist:artist,bpm:info.bpm,duration:info.duration,beats:info.beats,audio_url:audioUrl,cover_url:coverUrl,difficulty:diff,created_by:S.user.id});
        if(ins.error)throw ins.error;
        hideLoading(); closeSheet(); toast('Uploaded '+title); loadSongs();
      }catch(e2){hideLoading();err('Upload failed: '+((e2&&e2.message)||'check your connection')+'.');}
    };
  });
}
function openManage(){
  if(!S.songs.length){toast('No songs to manage yet.');return;}
  openSheet('<h2 style="margin-bottom:14px">Manage songs</h2>'+S.songs.map(s=>`<div class="row" style="cursor:default">${coverHTML(s)}<span class="txt"><span class="t" style="display:block">${esc(s.title)}</span><span class="s" style="display:block">${esc(s.artist)}</span></span><button class="btn danger small" data-del="${esc(s.id)}">Delete</button></div>`).join(''),
  sh=>{
    sh.onclick=async e=>{
      const b=e.target.closest('[data-del]'); if(!b)return;
      if(!b.dataset.armed){b.dataset.armed='1';b.textContent='Tap again';return;}
      const s=S.songs.find(x=>x.id===b.dataset.del); if(!s)return;
      try{
        const del=await sb.from('songs').delete().eq('id',s.id); if(del.error)throw del.error;
        try{await sb.storage.from('songs').remove([s.fileName]);}catch(x){}
        if(s.cover){try{await sb.storage.from('covers').remove([s.cover.split('/').pop()]);}catch(x){}}
        toast('Deleted '+s.title); closeSheet(); loadSongs();
      }catch(x){toast('Could not delete that song.');}
    };
  });
}

/* ---------- fullscreen ---------- */
function tryFullscreen(){
  if(document.fullscreenElement||document.webkitFullscreenElement||isStandalone())return;
  const el=document.documentElement, f=el.requestFullscreen||el.webkitRequestFullscreen;
  if(f){try{const p=f.call(el,{navigationUI:'hide'});if(p&&p.catch)p.catch(()=>{});}catch(e){}}
  try{if(screen.orientation&&screen.orientation.lock)screen.orientation.lock('portrait').catch(()=>{});}catch(e){}
}
function toggleFullscreen(){
  if(document.fullscreenElement||document.webkitFullscreenElement){(document.exitFullscreen||document.webkitExitFullscreen).call(document);return;}
  const el=document.documentElement;
  if(!(el.requestFullscreen||el.webkitRequestFullscreen)){toast('On iPhone, use Share then Add to Home Screen for full screen.');return;}
  tryFullscreen();
}

/* ---------- chart building ---------- */
function melodyNames(song,rng){
  const seq=MELODY_SEQ[song.key];
  if(seq)return seq.split(' ');
  const out=[]; let pi=3;
  for(let i=0;i<64;i++){pi=clamp(pi+[-2,-1,1,2][Math.floor(rng()*4)],0,PENTA.length-1);out.push(PENTA[pi]);}
  return out;
}
function assemble(times,rng,diff){
  const notes=[]; let lane=-1,rep=0,lastType='tap',id=0;
  const pick=()=>{let l,g=0;do{l=Math.floor(rng()*LANES);g++;}while(l===lane&&(rep>=1||rng()<0.8)&&g<20);rep=(l===lane)?rep+1:0;lane=l;return l;};
  for(let i=0;i<times.length;i++){
    const e=times[i], r=rng(), warm=notes.length>=6, n1=times[i+1], n2=times[i+2];
    if(warm&&!e.half&&r<0.13&&lastType!=='hold'&&n1&&n2&&!n1.half&&!n2.half&&(n2.t-e.t)>=0.95){
      notes.push({id:id++,t:e.t,lane:pick(),dur:n2.t-e.t-0.24,type:'hold',note:e.note});
      lastType='hold'; i+=1; continue;
    }
    if(warm&&diff!=='chill'&&!e.half&&r>=0.13&&r<0.2&&lastType!=='double'){
      const l1=pick(); let l2; do{l2=Math.floor(rng()*LANES);}while(l2===l1);
      notes.push({id:id++,t:e.t,lane:Math.min(l1,l2),dur:0,type:'double',note:e.note},{id:id++,t:e.t,lane:Math.max(l1,l2),dur:0,type:'double',note:e.note});
      lastType='double'; continue;
    }
    const bounce=warm&&r>=0.2&&r<0.33&&lastType!=='hold';
    notes.push({id:id++,t:e.t,lane:pick(),dur:0,type:bounce?'bounce':'tap',note:e.note,ph:rng()*6.28});
    lastType=bounce?'bounce':'tap';
  }
  notes.sort((a,b)=>a.t-b.t||a.lane-b.lane);
  return notes;
}
function buildChart(song,diff){
  const rng=mulberry32(hashStr(song.id+':'+diff));
  let times=[], bpm;
  if(song.kind==='melody'){
    bpm=MELODY_BPM[diff]; const gap=60/bpm;
    melodyNames(song,rng).forEach((nm,i)=>times.push({t:1.0+i*gap,s:1,note:nm}));
  }else{
    bpm=song.bpm||110;
    const live=song.beats.filter(b=>!b[2]), P=60/bpm;
    let stride=Math.max(1,Math.ceil(0.42/P)); if(diff==='chill')stride*=2;
    for(let i=0;i<live.length;i+=stride)times.push({t:live[i][0],s:live[i][1]});
    if(diff==='hard'){
      const extra=[];
      for(let i=0;i<times.length-1;i++){const a=times[i],b=times[i+1];if(a.s>0.55&&(b.t-a.t)>0.55)extra.push({t:a.t+(b.t-a.t)/2,s:a.s,half:true});}
      times=times.concat(extra).sort((x,y)=>x.t-y.t);
    }
  }
  const notes=assemble(times,rng,diff);
  let end=0; notes.forEach(n=>{end=Math.max(end,n.t+n.dur);});
  return {notes:notes,V:1.7*bpm/60,endT:end+1.2};
}

/* ---------- game ---------- */
const cv=$('cv'), ctx=cv.getContext('2d');
let G=null, cssW=360, cssH=640, dpr=1, raf=0, lastTs=0;
const mult=c=>c>=50?4:c>=25?3:c>=10?2:1;
const hueFor=c=>(38+Math.min(c,60)*5)%360;

async function prepare(song){
  if(song.kind==='melody')return;
  if(song.kind==='db'){
    if(!song.beats){
      showLoading('Loading song',0.1);
      const {data,error}=await sb.from('songs').select('beats').eq('id',song.id).single();
      if(error)throw error; song.beats=data.beats;
    }
    if(!song.buffer){
      showLoading('Loading song',0.35);
      const r=await fetch(song.audio); if(!r.ok)throw new Error('audio');
      const ab=await r.arrayBuffer(); showLoading('Preparing audio',0.8);
      song.buffer=await AC.decodeAudioData(ab);
    }
  }else if(song.kind==='local'){
    if(!song.buffer){
      showLoading('Preparing audio',0.5);
      const ab=await song.blob.arrayBuffer(); song.buffer=await AC.decodeAudioData(ab);
    }
  }
}
async function launch(song,diff){
  closeSheet(); initAudio();
  if(!AC){toast('This browser cannot play audio.');return;}
  showLoading('Loading',0.05);
  try{await prepare(song);}catch(e){hideLoading();toast('Could not load that song. Check your connection.');return;}
  hideLoading();
  if(S.set.full)tryFullscreen();
  startRun(song,diff);
}
function fit(){
  const st=$('stage'); if(!st||!st.clientWidth)return;
  dpr=Math.min(window.devicePixelRatio||1,2.5);
  cssW=st.clientWidth; cssH=st.clientHeight;
  cv.width=Math.round(cssW*dpr); cv.height=Math.round(cssH*dpr);
}
function startRun(song,diff){
  G={song:song,diff:diff,chart:buildChart(song,diff),rate:1,lap:1,lives:3,score:0,combo:0,maxCombo:0,hits:0,perfects:0,holdsDone:0,lapsCleared:0,
     notes:[],S:0,clock:-LEAD,state:'play',parts:[],floats:[],ripples:[],flashes:[0,0,0,0],shake:0,invuln:0,src:null,holds:new Map(),breakAt:0,over:false,newBest:false,H:{}};
  $('game').hidden=false; $('gPaused').hidden=true; $('gOver').hidden=true; $('gBanner').hidden=true;
  fit();
  $('gLives').innerHTML=ICON.heart+ICON.heart+ICON.heart;
  startLap();
  lastTs=0; cancelAnimationFrame(raf); raf=requestAnimationFrame(frame);
}
function startLap(){
  const c=G.chart;
  G.notes=c.notes.map(n=>Object.assign({},n,{state:'idle',consumed:0,age:0,voice:null,holdId:null}));
  G.V=c.V; G.endT=c.endT; G.holds.clear();
  G.S=AC.currentTime+0.12; G.clock=-LEAD; G.state='play';
  const song=G.song;
  if(song.buffer){
    const src=AC.createBufferSource(); src.buffer=song.buffer; src.playbackRate.value=G.rate; src.connect(songGain);
    src.start(G.S+LEAD/G.rate); G.src=src;
  }else G.src=null;
  G.H.lap=null; G.H.count=null;
}
function stopSong(fade){
  const s=G&&G.src; if(!s)return; G.src=null;
  try{
    if(fade){const t=AC.currentTime;songGain.gain.cancelScheduledValues(t);songGain.gain.setTargetAtTime(0.0001,t,0.15);setTimeout(()=>{try{s.stop();}catch(e){} try{songGain.gain.cancelScheduledValues(AC.currentTime);songGain.gain.value=0.9;}catch(e){}},700);}
    else{s.stop();}
  }catch(e){}
}
function laneX(l){return (l+0.5)*cssW/LANES;}
function burst(x,y,hue,n){for(let i=0;i<n;i++){const a=Math.random()*Math.PI*2,s=60+Math.random()*190;G.parts.push({x:x,y:y,vx:Math.cos(a)*s,vy:Math.sin(a)*s-70,life:0.5+Math.random()*0.4,hue:hue,size:2+Math.random()*3});}}
function addFloat(text,x,y,color){G.floats.push({text:text,x:x,y:y,life:0.8,color:color});}
function noteBottom(n){return (ROWS-(n.t-G.clock)*G.V);}
function noteHeight(n){return n.type==='hold'?1+n.dur*G.V:1;}

function fail(lane){
  G.flashes[lane]=1; G.combo=0; G.shake=1; wrongSfx(); vib(35);
  if(G.invuln>0)return;
  G.lives--; G.invuln=0.6;
  if(G.lives<=0){if(S.profile&&S.profile.revives>0&&sb)offerRevive();else endRun();}
}
function offerRevive(){
  G.state='revive'; finishHolds();
  try{AC.suspend();}catch(e){}
  $('rvCount').textContent=S.profile.revives; $('rvUse').disabled=false; $('gRevive').hidden=false;
}
function hitNote(n,id,d){
  const ad=Math.abs(d); let label,bonus;
  if(ad<=W_PERFECT){label='PERFECT';bonus=5;G.perfects++;}
  else if(ad<=W_GOOD){label='GOOD';bonus=2;}
  else{label='OK';bonus=0;}
  G.combo++; if(G.combo>G.maxCombo)G.maxCombo=G.combo;
  G.hits++; G.score+=(10+bonus)*mult(G.combo);
  n.hue=hueFor(G.combo);
  const rh=cssH/ROWS, x=laneX(n.lane), y=(ROWS-0.5)*rh;
  const melody=G.song.kind==='melody';
  if(n.type==='hold'){n.state='holding';n.holdId=id;G.holds.set(id,n);if(melody)n.voice=pianoNote(n.note,true);else tapTick(true);}
  else{n.state='hit';n.age=0;if(melody)pianoNote(n.note,false);else tapTick(label==='PERFECT');}
  burst(x,y,n.hue,label==='PERFECT'?14:9);
  G.ripples.push({x:x,y:y,r:6,life:0.45,hue:n.hue});
  addFloat(label,x,y-rh*0.55,label==='PERFECT'?'hsl('+n.hue+',85%,36%)':(label==='GOOD'?'#2b4a52':'#5b6f75'));
}
function press(lane,id){
  if(!G||G.state!=='play')return;
  const c=G.clock;
  const e=G.notes.find(n=>n.state==='idle'); if(!e)return;
  const d0=c-e.t;
  if(-d0*G.V>ROWS+0.2){G.ripples.push({x:laneX(lane),y:(ROWS-0.5)*cssH/ROWS,r:4,life:0.25,hue:200});return;}
  const tgt=G.notes.find(n=>n.state==='idle'&&n.lane===lane&&Math.abs(n.t-e.t)<=0.04);
  if(!tgt){fail(lane);return;}
  hitNote(tgt,id,c-tgt.t);
}
function release(id){
  if(!G||!G.holds.has(id))return;
  const n=G.holds.get(id); G.holds.delete(id);
  if(n.state==='holding'){
    if(n.voice)n.voice.off();
    if(G.clock<n.t+n.dur-0.15){n.state='broken';n.age=0;addFloat('Too soon',laneX(n.lane),(ROWS-0.5)*cssH/ROWS,COL.danger);fail(n.lane);}
    else{n.state='hit';n.age=0;}
  }
}
function finishHolds(){G.holds.forEach(n=>{if(n.voice)n.voice.off();});G.holds.clear();}

function lapClear(){
  G.lapsCleared++; stopSong(true); sfx('lap'); confetti(innerWidth/2,innerHeight*0.38,26);
  if(!reduceMotion())$('stage').animate([{filter:'brightness(1.12)'},{filter:'brightness(1)'}],{duration:500});
  G.state='break'; G.breakAt=performance.now()+1700;
  G.lives=Math.min(3,G.lives+1);
  const nextRate=Math.min(2.5,+(G.rate+0.1).toFixed(2));
  const b=$('gBanner'); b.hidden=false; b.style.animation='none'; void b.offsetWidth; b.style.animation='';
  b.innerHTML='Lap '+G.lap+' cleared<small>Next: '+nextRate.toFixed(1)+'× speed</small>';
  addFloat('+1 life',cssW/2,cssH*0.3,'#2b7a4b');
  G.nextRate=nextRate;
}
function nextLap(){
  G.lap++; G.rate=G.nextRate; $('gBanner').hidden=true; startLap();
}
function endRun(){
  if(G.over)return; G.over=true; G.state='over';
  finishHolds(); stopSong(true);
  const song=G.song, s=G.score;
  const reached=G.lap;
  if(song.kind!=='db'){const lb=store.get('tilefall:lbest',{}),pv=lb[song.id]||0;G.newBest=s>pv&&s>0;if(G.newBest){lb[song.id]=s;store.set('tilefall:lbest',lb);}}
  if(song.kind==='db'&&S.user&&sb){
    const prev=(S.best[song.id+'|'+G.diff]&&S.best[song.id+'|'+G.diff].score)||0;
    G.newBest=s>prev&&s>0;
    sb.rpc('submit_score',{p_song:song.id,p_diff:G.diff,p_score:s,p_laps:reached,p_combo:G.maxCombo,p_perfect:G.hits?Math.round(100*G.perfects/G.hits):0})
      .then(r=>{if(r&&!r.error&&r.data){const rec={song_id:song.id,diff:G.diff,score:s,laps:reached};S.best[song.id+'|'+G.diff]=rec;if(!S.best[song.id]||s>S.best[song.id].score)S.best[song.id]=rec;renderPlay();}},()=>{});
  }
  if(S.user&&sb){
    const ev=(k,a)=>{if(a>0)sb.rpc('quest_event',{p_kind:k,p_amount:a}).then(()=>{},()=>{});};
    ev('songs_played',1); ev('perfects',G.perfects); ev('max_combo',G.maxCombo); ev('holds',G.holdsDone); ev('max_laps',reached);
    if(G.lapsCleared>0)ev('songs_cleared',1);
  }
  setTimeout(()=>{if(!G||!G.over)return;
    $('oKicker').textContent='Run over';
    countUp($('oScore'),s,900);
    $('oBadge').hidden=!G.newBest;
    if(G.newBest){sfx('best');confetti(innerWidth/2,innerHeight*0.3,44);}else sfx('over');
    $('oLap').textContent='Lap '+reached+' · '+G.rate.toFixed(1)+'×';
    $('oTiles').textContent=G.hits; $('oCombo').textContent=G.maxCombo;
    $('oPerfect').textContent=(G.hits?Math.round(100*G.perfects/G.hits):0)+'%';
    $('oNote').textContent=song.kind==='db'?(S.user?'Need more revives? Finish quests or visit the shop.':'Sign in from the Me tab to save scores and join the ranks.'):'Practice and device songs are not ranked.';
    $('gOver').hidden=false;
  },550);
}
function leave(){
  if(G){finishHolds();stopSong(false);G.over=true;G.state='over';}
  cancelAnimationFrame(raf);
  $('game').hidden=true;
  renderPlay();
}
function pauseRun(){
  if(!G||G.state!=='play')return;
  G.state='paused'; finishHolds();
  try{AC.suspend();}catch(e){}
  $('gPaused').hidden=false;
}
function resumeRun(){
  if(!G||G.state!=='paused')return;
  try{AC.resume();}catch(e){}
  $('gPaused').hidden=true; G.state='play';
}

function update(dt){
  const rh=cssH/ROWS;
  G.shake=Math.max(0,G.shake-dt*4); G.invuln=Math.max(0,G.invuln-dt);
  for(let i=0;i<LANES;i++)G.flashes[i]=Math.max(0,G.flashes[i]-dt*3);
  G.parts=G.parts.filter(p=>{p.life-=dt;p.vy+=520*dt;p.x+=p.vx*dt;p.y+=p.vy*dt;return p.life>0;});
  G.floats=G.floats.filter(f=>{f.life-=dt;f.y-=28*dt;return f.life>0;});
  G.ripples=G.ripples.filter(r=>{r.life-=dt;r.r+=170*dt;return r.life>0;});
  if(G.state==='break'){
    G.notes.forEach(n=>{if(n.state==='hit')n.age+=dt;});
    if(performance.now()>=G.breakAt)nextLap();
    return;
  }
  if(G.state!=='play')return;
  const c=(AC.currentTime-G.S)*G.rate-LEAD; G.clock=c;
  for(const n of G.notes){
    if(n.state==='hit'||n.state==='missed'||n.state==='broken')n.age+=dt;
    else if(n.state==='idle'&&c>n.t+MISS_AFTER){n.state='missed';n.age=0;fail(n.lane);if(G.over)return;}
    else if(n.state==='holding'&&c>=n.t+n.dur-0.1){
      n.state='hit';n.age=0;G.holds.delete(n.holdId);if(n.voice)n.voice.off();
      G.holdsDone++; const bonus=Math.round(n.dur*10)*mult(G.combo); G.score+=bonus;
      addFloat('+'+bonus,laneX(n.lane),(ROWS-0.5)*rh,'hsl('+(n.hue||38)+',85%,36%)');
      burst(laneX(n.lane),(ROWS-0.5)*rh,n.hue||38,12);
    }
  }
  if(G.state==='play'&&c>G.endT)lapClear();
}

/* drawing */
function rr(x,y,w,h,r){r=Math.min(r,w/2,h/2);ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();}
const FONT_D='Syne, system-ui, sans-serif', FONT_M='"JetBrains Mono", Consolas, monospace';
function draw(){
  const W=cssW,Hh=cssH,lw=W/LANES,rh=Hh/ROWS,PAD=3,clock=G.clock;
  ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,W,Hh);
  ctx.save();
  if(G.shake>0)ctx.translate((Math.random()-0.5)*8*G.shake,(Math.random()-0.5)*8*G.shake);
  ctx.fillStyle=COL.board; ctx.fillRect(-12,-12,W+24,Hh+24);
  ctx.globalAlpha=0.14; ctx.fillStyle=COL.accent; ctx.fillRect(0,(ROWS-1)*rh,W,rh); ctx.globalAlpha=1;
  for(let i=0;i<LANES;i++)if(G.flashes[i]>0){ctx.globalAlpha=0.38*G.flashes[i];ctx.fillStyle=COL.danger;ctx.fillRect(i*lw,0,lw,Hh);ctx.globalAlpha=1;}
  ctx.strokeStyle='rgba(0,0,0,.12)'; ctx.lineWidth=1;
  for(let i=1;i<LANES;i++){ctx.beginPath();ctx.moveTo(i*lw,0);ctx.lineTo(i*lw,Hh);ctx.stroke();}
  ctx.setLineDash([6,6]); ctx.strokeStyle='rgba(0,0,0,.2)';
  ctx.beginPath(); ctx.moveTo(0,(ROWS-0.5)*rh); ctx.lineTo(W,(ROWS-0.5)*rh); ctx.stroke(); ctx.setLineDash([]);
  ctx.font='500 12px '+FONT_M; ctx.textAlign='center'; ctx.textBaseline='alphabetic'; ctx.fillStyle='rgba(0,0,0,.3)';
  ['D','F','J','K'].forEach((k,i)=>ctx.fillText(k,(i+0.5)*lw,Hh-10));

  const target=G.state==='play'?G.notes.find(n=>n.state==='idle'):null;
  for(const n of G.notes){
    if(n.state==='hit'&&n.age>0.4)continue;
    const hrows=noteHeight(n);
    let bot=noteBottom(n);
    if(n.type==='bounce'&&n.state==='idle'){
      const k=clamp((n.t-clock)/0.9,0,1);
      bot+=Math.sin(n.ph+clock*7)*0.5*k;
    }
    const x=n.lane*lw+PAD, w=lw-PAD*2, b=bot*rh-PAD, top=(bot-hrows)*rh+PAD, h=b-top;
    if(b<-6||top>Hh+6)continue;
    if(n.state==='hit'){rr(x,top,w,h,9);ctx.fillStyle='hsla('+n.hue+',90%,58%,'+Math.max(0,1-n.age/0.4).toFixed(3)+')';ctx.fill();continue;}
    if(n.state==='missed'||n.state==='broken'){rr(x,top,w,h,9);ctx.globalAlpha=0.85;ctx.fillStyle=COL.danger;ctx.fill();ctx.globalAlpha=1;continue;}
    const g=ctx.createLinearGradient(0,top,0,b);
    g.addColorStop(0,COL.hi); g.addColorStop(0.14,COL.tile); g.addColorStop(1,COL.tile);
    rr(x,top,w,h,9); ctx.fillStyle=g; ctx.fill();
    if(n.state==='holding'){
      const ch=clamp((clock-n.t)*G.V*rh,0,h);
      ctx.save(); rr(x,top,w,h,9); ctx.clip();
      const gg=ctx.createLinearGradient(0,b-ch,0,b); gg.addColorStop(0,'hsl('+n.hue+',95%,66%)'); gg.addColorStop(1,'hsl('+n.hue+',90%,52%)');
      ctx.fillStyle=gg; ctx.fillRect(x,b-ch,w,ch); ctx.restore();
    }
    if(n.type==='hold'){ctx.fillStyle='rgba(255,255,255,.1)';ctx.fillRect(x+w/2-1.5,top+16,3,Math.max(0,h-32));}
    if(n.type==='bounce'){
      ctx.strokeStyle='rgba(255,255,255,.45)'; ctx.lineWidth=2.5; ctx.lineCap='round'; ctx.lineJoin='round';
      const cx=x+w/2, cy=top+h/2;
      ctx.beginPath(); ctx.moveTo(cx-8,cy-3); ctx.lineTo(cx,cy-11); ctx.lineTo(cx+8,cy-3); ctx.moveTo(cx-8,cy+3); ctx.lineTo(cx,cy+11); ctx.lineTo(cx+8,cy+3); ctx.stroke();
    }
    if(n.type==='double'){ctx.fillStyle=COL.accent;rr(x+w/2-12,top+7,24,5,2.5);ctx.fill();}
    if(n===target||(target&&n.state==='idle'&&Math.abs(n.t-target.t)<=0.04)){ctx.lineWidth=2;ctx.strokeStyle=COL.accent;rr(x+1,top+1,w-2,h-2,8);ctx.stroke();}
  }
  for(const r of G.ripples){ctx.globalAlpha=Math.max(0,r.life/0.45)*0.7;ctx.lineWidth=2.5;ctx.strokeStyle='hsl('+r.hue+',90%,50%)';ctx.beginPath();ctx.arc(r.x,r.y,r.r,0,Math.PI*2);ctx.stroke();}
  ctx.globalAlpha=1;
  for(const p of G.parts){ctx.globalAlpha=Math.min(1,p.life*2.2);ctx.fillStyle='hsl('+p.hue+',90%,55%)';ctx.beginPath();ctx.arc(p.x,p.y,p.size,0,Math.PI*2);ctx.fill();}
  ctx.globalAlpha=1;
  ctx.textAlign='center'; ctx.lineJoin='round'; ctx.font='800 15px '+FONT_D;
  for(const f of G.floats){ctx.globalAlpha=Math.min(1,f.life/0.3);ctx.lineWidth=4;ctx.strokeStyle='rgba(255,255,255,.92)';ctx.strokeText(f.text,f.x,f.y);ctx.fillStyle=f.color;ctx.fillText(f.text,f.x,f.y);}
  ctx.globalAlpha=1; ctx.restore();
}
function hud(){
  const H=G.H;
  if(H.score!==G.score){$('gScore').textContent=fmt(G.score);H.score=G.score;}
  const ct=G.combo>=2?G.combo+' combo · ×'+mult(G.combo):''; if(ct!==H.combo){const cp=$('gCombo');cp.textContent=ct;H.combo=ct;if(ct&&!reduceMotion())cp.animate([{transform:'scale(1.25)'},{transform:'scale(1)'}],{duration:170});}
  if(H.lives!==G.lives){document.querySelectorAll('#gLives .heart').forEach((h,i)=>h.classList.toggle('lost',i>=G.lives));H.lives=G.lives;}
  const lt='Lap '+G.lap+' · '+G.rate.toFixed(1)+'×'; if(H.lap!==lt){$('gLap').textContent=lt;H.lap=lt;}
  const p=G.state==='play'?clamp(G.clock/G.endT,0,1):(G.state==='break'?1:0); const pp=(p*100).toFixed(1); if(H.prog!==pp){$('gProg').style.width=pp+'%';H.prog=pp;}
  const cnt=(G.state==='play'&&G.clock<-0.05)?String(Math.ceil(-G.clock)):''; if(H.count!==cnt){const e=$('gCount');e.hidden=!cnt;e.textContent=cnt;if(cnt){sfx('count');if(!reduceMotion())e.animate([{transform:'scale(1.4)',opacity:0},{transform:'scale(1)',opacity:.85}],{duration:260,easing:'ease-out'});}else if(H.count)sfx('go');H.count=cnt;}
}
function frame(ts){
  const dt=lastTs?Math.min(0.05,(ts-lastTs)/1000):0; lastTs=ts;
  if(G&&!$('game').hidden){
    if(G.state!=='paused'&&G.state!=='over'&&G.state!=='revive')update(dt);
    else if(G.state==='over'){G.shake=Math.max(0,G.shake-dt*4);G.parts=G.parts.filter(p=>{p.life-=dt;p.vy+=520*dt;p.x+=p.vx*dt;p.y+=p.vy*dt;return p.life>0;});G.floats=G.floats.filter(f=>{f.life-=dt;f.y-=28*dt;return f.life>0;});}
    if(G&&!$('game').hidden){draw();hud();}
  }
  raf=requestAnimationFrame(frame);
}

/* input */
const pointers=new Map();
cv.addEventListener('pointerdown',e=>{
  e.preventDefault();
  const r=cv.getBoundingClientRect(), lane=clamp(Math.floor((e.clientX-r.left)/r.width*LANES),0,LANES-1);
  pointers.set(e.pointerId,lane);
  try{cv.setPointerCapture(e.pointerId);}catch(x){}
  press(lane,'p'+e.pointerId);
});
const pUp=e=>{if(pointers.has(e.pointerId)){pointers.delete(e.pointerId);release('p'+e.pointerId);}};
cv.addEventListener('pointerup',pUp); cv.addEventListener('pointercancel',pUp);
cv.addEventListener('contextmenu',e=>e.preventDefault());
const KEYMAP={KeyD:0,KeyF:1,KeyJ:2,KeyK:3};
window.addEventListener('keydown',e=>{
  if($('game').hidden)return;
  if(e.repeat)return;
  if(e.code in KEYMAP){e.preventDefault();press(KEYMAP[e.code],'k'+e.code);return;}
  if(e.code==='Escape'||e.code==='KeyP'){if(G&&G.state==='play')pauseRun();else if(G&&G.state==='paused')resumeRun();}
});
window.addEventListener('keyup',e=>{if(e.code in KEYMAP)release('k'+e.code);});
document.addEventListener('visibilitychange',()=>{if(document.hidden)pauseRun();});
window.addEventListener('blur',pauseRun);
window.addEventListener('resize',()=>{if(!$('game').hidden)fit();});
$('gPause').addEventListener('click',pauseRun);
$('gResume').addEventListener('click',resumeRun);
$('gQuit').addEventListener('click',leave);
$('rvEnd').addEventListener('click',()=>{$('gRevive').hidden=true;try{AC.resume();}catch(e){}endRun();});
$('rvUse').addEventListener('click',async()=>{
  const b=$('rvUse'); b.disabled=true;
  let left=null;
  try{const r=await sb.rpc('use_revive');if(!r.error&&typeof r.data==='number')left=r.data;}catch(e){}
  if(left==null){toast('Could not use a revive.');sfx('err');$('gRevive').hidden=true;try{AC.resume();}catch(e){}endRun();return;}
  S.profile.revives=left; updateChips();
  G.lives=1; G.invuln=2.4; G.combo=0; G.state='play';
  $('gRevive').hidden=true; try{AC.resume();}catch(e){}
  sfx('revive'); confetti(innerWidth/2,innerHeight*0.45,30);
});
$('oMenu').addEventListener('click',leave);
$('oAgain').addEventListener('click',()=>{const s=G.song,d=G.diff;$('gOver').hidden=true;try{AC.resume();}catch(e){}startRun(s,d);});

/* ---------- shared with features.js ---------- */
window.TF={S:S,sb:sb,$:$,esc:esc,fmt:fmt,clamp:clamp,toast:toast,openSheet:openSheet,closeSheet:closeSheet,avatar:avatar,decorBits:decorBits,
  coverHTML:coverHTML,openAuth:openAuth,sfx:sfx,confetti:confetti,countUp:countUp,chipsHTML:chipsHTML,updateChips:updateChips,setBadge:setBadge,
  refreshProfile:refreshProfile,loadItems:loadItems,applyProfileTheme:applyProfileTheme,setTab:setTab,renderAll:renderAll,renderMe:renderMe,
  reduceMotion:reduceMotion,hooks:HOOKS,screens:SCREENS,vib:vib};

/* ---------- boot ---------- */
const bootAt=performance.now();
function hideSplash(){
  const sp=$('splash'); if(!sp)return;
  const wait=Math.max(0,1700-(performance.now()-bootAt));
  setTimeout(()=>{sp.classList.add('out');setTimeout(()=>sp.remove(),600);},wait);
}
function boot(){
  if('serviceWorker' in navigator&&location.protocol.startsWith('http')){
    window.addEventListener('load',()=>{navigator.serviceWorker.register('sw.js').catch(()=>{});});
  }
  if(location.hash==='#debug')window.__tf={G:()=>G,S:S,press:press,release:release,launch:launch,findSong:findSong};
  let autoFull=false;
  document.addEventListener('click',()=>{
    initAudio();
    if(!autoFull&&S.set.full){autoFull=true;tryFullscreen();}
  },true);
  document.addEventListener('pointerdown',e=>{
    if(e.target.closest('#cv'))return;
    const el=e.target.closest('button,.chip,.tab,.toggle');
    if(el&&!el.disabled)sfx(el.classList.contains('tab')?'tab':'tap');
  },true);
  renderAll(); setTab('play');
  Promise.all([loadSongs(),loadLocal()]).then(hideSplash,hideSplash);
  setTimeout(hideSplash,4500);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)loadSongs();});
  if(sb){
    sb.auth.getSession().then(r=>{
      const ses=r&&r.data&&r.data.session;
      if(ses&&!S.user){S.user=ses.user;afterSignIn();}
    }).catch(()=>{});
    try{
      sb.channel('tf-songs').on('postgres_changes',{event:'*',schema:'public',table:'songs'},p=>{
        if(p.eventType==='INSERT'&&p.new&&p.new.title){toast('New song: '+p.new.title);sfx('ok');}
        loadSongs();
      }).subscribe();
    }catch(e){}
  }
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();
})();
