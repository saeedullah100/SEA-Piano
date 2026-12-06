/* Friends, chat, profiles, quests and shop. Loaded after app.js, which shares its helpers through window.TF. */
(function(){
'use strict';
const T=window.TF; if(!T)return;
const {S,sb,$,esc,fmt,toast,openSheet,closeSheet,avatar,decorBits,sfx,confetti}=T;
const me=()=>S.user&&S.user.id;
const guestCard=msg=>`<div class="card"><h3>Sign in to join in</h3><p>${esc(msg)}</p><div class="btns"><button class="btn primary" data-act="signin" style="font-size:16px;padding:12px">Sign in or create account</button></div></div>`;
const pad2=n=>String(n).padStart(2,'0');
const timeOf=ts=>{const d=new Date(ts);return pad2(d.getHours())+':'+pad2(d.getMinutes());};
function ago(ts){const s=(Date.now()-new Date(ts).getTime())/1000;if(s<60)return 'now';if(s<3600)return Math.floor(s/60)+'m';if(s<86400)return Math.floor(s/3600)+'h';return Math.floor(s/86400)+'d';}
const online=p=>!!(p&&p.last_seen&&Date.now()-new Date(p.last_seen).getTime()<150000);
function seenText(p){if(!p||!p.last_seen)return '';return online(p)?'Online now':'Seen '+ago(p.last_seen)+' ago';}

/* ===================== friends and chat ===================== */
const F={seg:'chats',people:{},reqs:[],msgs:[],blocked:new Set(),find:{q:'',rows:[],state:'idle'},chatWith:null,rt:null,beat:null,focusQ:false};

function relation(id){
  const r=F.reqs.find(x=>x.from_id===id||x.to_id===id);
  if(!r)return 'none';
  if(r.status==='accepted')return 'friends';
  return r.from_id===me()?'pending_out':'pending_in';
}
T.friendIds=()=>new Set(F.reqs.filter(r=>r.status==='accepted').map(r=>r.from_id===me()?r.to_id:r.from_id));

async function loadPeople(ids){
  ids=[...new Set(ids)].filter(Boolean); if(!ids.length||!sb)return;
  try{
    const {data}=await sb.from('profiles').select('id,username,display_name,frame,banner,badge,title,last_seen').in('id',ids);
    (data||[]).forEach(p=>{F.people[p.id]=p;});
  }catch(e){}
}
function convos(){
  const map=new Map();
  F.msgs.forEach(m=>{
    const o=m.from_id===me()?m.to_id:m.from_id; if(F.blocked.has(o))return;
    const c=map.get(o)||{id:o,last:null,unread:0}; c.last=m;
    if(m.to_id===me()&&!m.read_at)c.unread++;
    map.set(o,c);
  });
  return [...map.values()].sort((a,b)=>new Date(b.last.created_at)-new Date(a.last.created_at));
}
function updateBadge(){
  if(!me()){T.setBadge('friends',false);return;}
  const unread=convos().reduce((a,c)=>a+c.unread,0), inc=F.reqs.filter(r=>r.status==='pending'&&r.to_id===me()).length;
  T.setBadge('friends',unread>0||inc>0);
}
async function loadFriends(){
  if(!sb||!me())return;
  try{
    const {data}=await sb.from('friend_requests').select('*'); F.reqs=data||[];
    const ids=[]; F.reqs.forEach(r=>{ids.push(r.from_id,r.to_id);});
    await loadPeople(ids.filter(i=>i!==me()));
    if(F.reqs.some(r=>r.status==='accepted'))sb.rpc('quest_event',{p_kind:'friends_added',p_amount:1}).then(()=>{},()=>{});
  }catch(e){}
  updateBadge(); if(S.tab==='friends'&&F.seg!=='find')render(); else if(S.tab==='friends')fillFind();
}
async function loadMsgs(){
  if(!sb||!me())return;
  try{
    const {data}=await sb.from('messages').select('*').order('created_at',{ascending:false}).limit(500);
    F.msgs=(data||[]).reverse();
    await loadPeople(F.msgs.map(m=>m.from_id===me()?m.to_id:m.from_id).filter(i=>!F.people[i]));
  }catch(e){}
  updateBadge(); if(S.tab==='friends'&&F.seg!=='find'&&!F.chatWith)render();
}
async function loadBlocks(){
  if(!sb||!me())return;
  try{const {data}=await sb.from('blocks').select('blocked_id');F.blocked=new Set((data||[]).map(b=>b.blocked_id));}catch(e){}
}

function personRow(p,right,sub){
  return `<div class="row" data-uid="${esc(p.id)}" role="button" tabindex="0" style="cursor:pointer">${avatar(p,44)}<span class="txt"><span class="t" style="display:block">${esc(p.display_name)}${online(p)?'<i class="dot-on"></i>':''}</span><span class="s" style="display:flex;gap:6px;align-items:center;min-width:0">${sub||decorBits(p)||'@'+esc(p.username)}</span></span><span class="act">${right||''}</span></div>`;
}
function chatsHTML(){
  const list=convos();
  if(!list.length)return `<div class="card"><h3>No chats yet</h3><p>Find someone and say hi.</p><div class="btns"><button class="btn primary" data-seg="find" style="font-size:16px;padding:12px">Find people</button></div></div>`;
  return '<div class="stagger">'+list.map(c=>{
    const p=F.people[c.id]||{id:c.id,display_name:'Player',username:''};
    const mine=c.last.from_id===me();
    return `<div class="row" data-chat="${esc(c.id)}" role="button" tabindex="0" style="cursor:pointer">${avatar(p,44)}<span class="txt"><span class="t" style="display:block">${esc(p.display_name)}${online(p)?'<i class="dot-on"></i>':''}</span><span class="s" style="display:block;${c.unread?'color:var(--text);font-weight:700':''}">${mine?'You: ':''}${esc(c.last.body)}</span></span><span class="r">${c.unread?`<span class="pill">${c.unread}</span>`:''}<small>${ago(c.last.created_at)}</small></span></div>`;
  }).join('')+'</div>';
}
function friendsHTML(){
  const inc=F.reqs.filter(r=>r.status==='pending'&&r.to_id===me());
  const out=F.reqs.filter(r=>r.status==='pending'&&r.from_id===me());
  const fr=F.reqs.filter(r=>r.status==='accepted').map(r=>({r:r,p:F.people[r.from_id===me()?r.to_id:r.from_id]})).filter(x=>x.p);
  let h='';
  if(inc.length)h+='<div class="label">Requests</div><div class="stagger">'+inc.map(r=>{const p=F.people[r.from_id];return p?personRow(p,`<button class="btn xs accent" data-accept="${r.id}">Accept</button><button class="btn xs" data-decline="${r.id}">No</button>`):'';}).join('')+'</div>';
  h+=`<div class="label" style="${inc.length?'':'margin-top:6px'}">Friends (${fr.length})</div>`;
  if(!fr.length)h+=`<div class="card"><h3>No friends yet</h3><p>Everyone who plays shows up in Find. Add a few.</p><div class="btns"><button class="btn primary" data-seg="find" style="font-size:16px;padding:12px">Find people</button></div></div>`;
  else h+='<div class="stagger">'+fr.sort((a,b)=>(online(b.p)-online(a.p))||a.p.display_name.localeCompare(b.p.display_name)).map(x=>personRow(x.p,`<button class="btn xs" data-msg="${esc(x.p.id)}">Message</button>`,esc(seenText(x.p)))).join('')+'</div>';
  if(out.length)h+='<div class="label">Sent requests</div><div class="stagger">'+out.map(r=>{const p=F.people[r.to_id];return p?personRow(p,`<button class="btn xs" data-cancel="${r.id}">Cancel</button>`):'';}).join('')+'</div>';
  return h;
}
function findHTML(){
  return '<input class="search" id="fQ" type="search" placeholder="Search by name or username" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="30"><div id="fList"></div>';
}
function relBtn(p){
  const r=p.relation||relation(p.id);
  if(r==='friends')return '<span class="rw" style="color:var(--good)">Friends</span>';
  if(r==='pending_out')return '<span class="rw" style="color:var(--muted)">Requested</span>';
  if(r==='pending_in'){const q=F.reqs.find(x=>x.from_id===p.id&&x.status==='pending');return q?`<button class="btn xs accent" data-accept="${q.id}">Accept</button>`:'';}
  return `<button class="btn xs accent" data-add="${esc(p.id)}">Add</button>`;
}
function fillFind(){
  const box=$('fList'); if(!box)return;
  if(F.find.q.length<2){box.innerHTML='<div class="empty">Type at least 2 letters of a name or username to find someone.</div>';return;}
  if(F.find.state==='error'){box.innerHTML='<div class="empty">Could not load people. Check your connection.</div>';return;}
  if(F.find.state==='loading'&&!F.find.rows.length){box.innerHTML='<div class="empty">Searching</div>';return;}
  if(!F.find.rows.length){box.innerHTML='<div class="empty">'+(F.find.q?'Nobody matches that.':'No other players yet. Share the game so friends can join.')+'</div>';return;}
  box.innerHTML='<div class="'+(F.find.animate?'stagger':'')+'">'+F.find.rows.map(p=>personRow(p,relBtn(p))).join('')+'</div>';
  F.find.animate=false;
}
async function runFind(){
  if(!sb||!me())return;
  if(F.find.q.length<2){F.find.rows=[];F.find.state='idle';fillFind();return;}
  F.find.state='loading'; F.find.animate=!F.find.rows.length; fillFind();
  try{
    const {data,error}=await sb.rpc('suggest_people',{p_q:F.find.q||null,p_limit:40});
    if(error)throw error;
    F.find.rows=(data||[]).map(p=>Object.assign({},F.people[p.id],p)); F.find.state='ok';
    F.find.rows.forEach(p=>{F.people[p.id]=Object.assign({},F.people[p.id],p);});
  }catch(e){F.find.state='error';}
  fillFind();
}

function render(){
  const el=$('screen-friends'); if(!el)return;
  const sc=el.querySelector('.scroll'), top=sc?sc.scrollTop:0;
  const inc=F.reqs.filter(r=>r.status==='pending'&&r.to_id===me()).length;
  const unread=convos().reduce((a,c)=>a+c.unread,0);
  let h='<div class="wrap"><div class="bar"><h1>Friends</h1></div><div class="scroll">';
  if(!me())h+=guestCard('Add friends, see their scores and chat with anyone who plays.');
  else{
    const pill=n=>n?` <span class="pill">${n}</span>`:'';
    h+=`<div class="seg" id="fSeg" style="margin-bottom:14px"><button data-seg="chats" aria-pressed="${F.seg==='chats'}">Chats${pill(unread)}</button><button data-seg="friends" aria-pressed="${F.seg==='friends'}">Friends${pill(inc)}</button><button data-seg="find" aria-pressed="${F.seg==='find'}">Find</button></div>`;
    h+=F.seg==='chats'?chatsHTML():(F.seg==='friends'?friendsHTML():findHTML());
  }
  h+='</div></div>';
  if(el._h===h)return; el._h=h; el.innerHTML=h;
  const ns=el.querySelector('.scroll'); if(ns)ns.scrollTop=top;
  if(me()&&F.seg==='find'){const q=$('fQ');if(q){q.value=F.find.q;if(F.focusQ){q.focus();}}fillFind();}
}

async function sendReq(id){
  const r=await sb.from('friend_requests').insert({from_id:me(),to_id:id,status:'pending'});
  if(r.error&&r.error.code!=='23505'){sfx('err');toast('Could not send the request.');return;}
  sfx('ok'); toast('Request sent');
  await loadFriends(); if(S.tab==='friends'&&F.seg==='find')runFind();
}
async function acceptReq(rid,btn){
  const r=await sb.from('friend_requests').update({status:'accepted'}).eq('id',rid);
  if(r.error){sfx('err');toast('Could not accept that.');return;}
  sfx('friend');
  if(btn){const b=btn.getBoundingClientRect();confetti(b.left+b.width/2,b.top+b.height/2,26);}
  toast('You are now friends');
  await loadFriends(); if(S.tab==='friends'&&F.seg==='find')runFind();
}
async function deleteReq(rid){
  const r=await sb.from('friend_requests').delete().eq('id',rid);
  if(r.error){sfx('err');toast('Could not do that.');return false;}
  sfx('tap'); await loadFriends(); if(S.tab==='friends'&&F.seg==='find')runFind(); return true;
}

$('screen-friends').addEventListener('click',async e=>{
  if(e.target.closest('[data-act="signin"]')){T.openAuth('in');return;}
  const sg=e.target.closest('[data-seg]');
  if(sg){F.seg=sg.dataset.seg;F.focusQ=false;render();if(F.seg==='find'&&me()){runFind();}return;}
  let b=e.target.closest('[data-add]'); if(b){b.disabled=true;sendReq(b.dataset.add);return;}
  b=e.target.closest('[data-accept]'); if(b){b.disabled=true;acceptReq(b.dataset.accept,b);return;}
  b=e.target.closest('[data-decline]'); if(b){b.disabled=true;deleteReq(b.dataset.decline);return;}
  b=e.target.closest('[data-cancel]'); if(b){b.disabled=true;deleteReq(b.dataset.cancel);return;}
  b=e.target.closest('[data-msg]'); if(b){openChat(b.dataset.msg);return;}
  b=e.target.closest('[data-chat]'); if(b){openChat(b.dataset.chat);return;}
  b=e.target.closest('[data-uid]'); if(b){viewProfile(b.dataset.uid);}
});
$('screen-friends').addEventListener('keydown',e=>{
  if(e.key==='Enter'&&e.target.matches('[data-uid],[data-chat]')){e.target.click();}
});
$('screen-friends').addEventListener('input',e=>{
  if(e.target.id!=='fQ')return;
  F.find.q=e.target.value.trim(); F.focusQ=true;
  clearTimeout(F.findTimer); F.findTimer=setTimeout(runFind,260);
});

/* ---- chat ---- */
function bubble(m){return `<div class="msg ${m.from_id===me()?'me':'them'}">${esc(m.body)}<small>${timeOf(m.created_at)}</small></div>`;}
function threadWith(id){return F.msgs.filter(m=>(m.from_id===id&&m.to_id===me())||(m.from_id===me()&&m.to_id===id));}
function paintThread(id){
  const box=$('cMsgs'); if(!box)return;
  const list=threadWith(id), p=F.people[id]||{display_name:'them'};
  box.innerHTML=list.length?list.map(bubble).join(''):`<div class="empty" style="margin:auto;text-align:center">Say hi to ${esc(p.display_name)}.</div>`;
  box.scrollTop=box.scrollHeight;
}
function appendMsg(m){
  const box=$('cMsgs'); if(!box)return;
  if(box.querySelector('.empty')){paintThread(F.chatWith);return;}
  box.insertAdjacentHTML('beforeend',bubble(m)); box.scrollTop=box.scrollHeight;
}
async function markRead(id){
  const un=F.msgs.filter(m=>m.from_id===id&&m.to_id===me()&&!m.read_at); if(!un.length)return;
  const now=new Date().toISOString(); un.forEach(m=>{m.read_at=now;});
  sb.from('messages').update({read_at:now}).eq('from_id',id).eq('to_id',me()).is('read_at',null).then(()=>{},()=>{});
  updateBadge();
}
async function sendMsg(id){
  const inp=$('cIn'); if(!inp)return;
  const body=inp.value.trim(); if(!body)return;
  inp.value='';
  const r=await sb.from('messages').insert({from_id:me(),to_id:id,body:body}).select().single();
  if(r.error||!r.data){
    inp.value=body; sfx('err');
    toast(/slow down/i.test((r.error&&r.error.message)||'')?'Slow down a little.':'Could not send. They may have blocked you.');
    return;
  }
  if(!F.msgs.some(x=>x.id===r.data.id))F.msgs.push(r.data);
  sfx('send'); appendMsg(r.data);
}
function openChat(id){
  if(!me()){T.openAuth('in');return;}
  const p=F.people[id]||{id:id,display_name:'Player',username:''};
  F.chatWith=id;
  openSheet(`<div class="chat-head"><button class="ht" id="cHead" aria-label="Open profile">${avatar(p,40)}<span class="nm">${esc(p.display_name)}${online(p)?'<i class="dot-on"></i>':''}</span></button></div>
    <div class="chat-msgs" id="cMsgs"></div>
    <div class="chat-in"><input id="cIn" type="text" maxlength="500" placeholder="Message" autocomplete="off" enterkeyhint="send"><button class="btn primary small" id="cSend" style="font-size:15px">Send</button></div>`,
  sh=>{
    paintThread(id); markRead(id);
    sh.querySelector('#cSend').onclick=()=>sendMsg(id);
    sh.querySelector('#cIn').addEventListener('keydown',e=>{if(e.key==='Enter')sendMsg(id);});
    sh.querySelector('#cHead').onclick=()=>viewProfile(id);
  },'tall',()=>{F.chatWith=null;if(S.tab==='friends'&&F.seg!=='find')render();});
}
function onMsg(m){
  if(!m||F.msgs.some(x=>x.id===m.id))return;
  F.msgs.push(m);
  const other=m.from_id===me()?m.to_id:m.from_id;
  const go=()=>{
    if(m.to_id!==me())return;
    const open=F.chatWith===other&&!$('sheetWrap').hidden;
    if(open){appendMsg(m);markRead(other);sfx('recv');}
    else if(!F.blocked.has(other)){
      sfx('recv'); const p=F.people[other];
      toast((p?p.display_name:'New message')+': '+m.body.slice(0,60));
    }
    updateBadge(); if(S.tab==='friends'&&F.seg!=='find'&&!F.chatWith)render();
  };
  if(F.people[other])go(); else loadPeople([other]).then(go);
}

/* ---- profile sheet ---- */
async function viewProfile(id){
  if(!sb)return;
  if(id===me()){closeSheet();T.setTab('me');return;}
  openSheet('<div class="empty">Loading</div>');
  let p=F.people[id], scores=[];
  try{
    const a=await sb.from('profiles').select('id,username,display_name,frame,banner,badge,title,last_seen').eq('id',id).single();
    if(a.data){p=a.data;F.people[id]=p;}
  }catch(e){}
  try{
    const b=await sb.from('best_scores').select('song_id,score,laps').eq('user_id',id).order('score',{ascending:false});
    scores=b.data||[];
  }catch(e){}
  if(!p){closeSheet();toast('Could not load that profile.');return;}
  const ban=p.banner&&S.items[p.banner], rel=relation(id), req=F.reqs.find(x=>x.from_id===id||x.to_id===id);
  const rows=scores.map(s=>({s:s,song:S.songs.find(x=>x.id===s.song_id)})).filter(x=>x.song).slice(0,12);
  let btns='';
  if(rel==='none')btns+='<button class="btn primary" data-pa="add">Add friend</button>';
  else if(rel==='pending_out')btns+='<button class="btn ghost" data-pa="cancel">Request sent. Tap to cancel</button>';
  else if(rel==='pending_in')btns+='<button class="btn primary" data-pa="accept">Accept friend request</button>';
  else btns+='<button class="btn ghost" data-pa="remove">Friends. Tap to remove</button>';
  btns+='<button class="btn" data-pa="msg">Message</button>';
  btns+='<div style="display:flex;gap:8px"><button class="btn ghost" data-pa="report">Report</button><button class="btn danger" data-pa="block">Block</button></div>';
  openSheet(`<div class="preview-ban" style="${ban&&ban.data.bg?'background:'+ban.data.bg:''}"></div>
    <div class="prof-top">${avatar(p,76)}<div class="who"><div class="nm">${esc(p.display_name)}</div><div class="un">@${esc(p.username)} ${esc(seenText(p))?' · '+esc(seenText(p)):''}</div><div style="display:flex;gap:6px;align-items:center;margin-top:6px">${decorBits(p)}</div></div></div>
    <div class="label" style="margin-top:6px">Top scores</div>
    <div class="prof-scores">${rows.length?rows.map(x=>`<div class="row">${T.coverHTML(x.song)}<span class="txt"><span class="t" style="display:block">${esc(x.song.title)}</span><span class="s" style="display:block">Lap ${x.s.laps}</span></span><span class="r">${fmt(x.s.score)}</span></div>`).join(''):'<div class="empty">No scores yet.</div>'}</div>
    <div class="btns" style="margin-top:16px">${btns}</div>`,
  sh=>{
    sh.querySelectorAll('[data-pa]').forEach(b=>b.addEventListener('click',async()=>{
      const a=b.dataset.pa;
      if(a==='add'){b.disabled=true;await sendReq(id);viewProfile(id);}
      else if(a==='accept'){b.disabled=true;await acceptReq(req.id,b);viewProfile(id);}
      else if(a==='cancel'||a==='remove'){b.disabled=true;if(await deleteReq(req.id))viewProfile(id);}
      else if(a==='msg')openChat(id);
      else if(a==='report')openReport(id);
      else if(a==='block'){
        if(!b.dataset.armed){b.dataset.armed='1';b.textContent='Tap again to block';return;}
        const r=await sb.from('blocks').insert({blocker_id:me(),blocked_id:id});
        if(r.error&&r.error.code!=='23505'){sfx('err');toast('Could not block them.');return;}
        if(req)await sb.from('friend_requests').delete().eq('id',req.id);
        F.blocked.add(id); await loadFriends(); closeSheet(); toast('Blocked '+p.display_name);
      }
    }));
  });
}
function openReport(id){
  const reasons=['Spam','Bad language','Harassment','Cheating','Something else'];
  openSheet(`<h2 style="margin-bottom:6px">Report</h2><p class="hint" style="margin-bottom:14px">What is the problem?</p><div class="btns">${reasons.map(r=>`<button class="btn" data-r="${esc(r)}">${esc(r)}</button>`).join('')}</div>`,
  sh=>sh.querySelectorAll('[data-r]').forEach(b=>b.onclick=async()=>{
    const r=await sb.from('reports').insert({reporter_id:me(),reported_id:id,reason:b.dataset.r});
    closeSheet();
    if(r.error){sfx('err');toast('Could not send the report.');}else{sfx('ok');toast('Thanks, the report was sent.');}
  }));
}
T.viewProfile=viewProfile;

/* ---- realtime and presence ---- */
function startSocial(){
  if(!sb||!me())return;
  stopSocial();
  F.msgs=[];F.reqs=[];
  loadBlocks().then(()=>{loadFriends();loadMsgs();});
  try{
    F.rt=sb.channel('tf-social-'+me())
      .on('postgres_changes',{event:'INSERT',schema:'public',table:'messages'},p=>onMsg(p.new))
      .on('postgres_changes',{event:'*',schema:'public',table:'friend_requests'},()=>loadFriends())
      .subscribe();
  }catch(e){}
  const beat=()=>{
    if(document.hidden||!me())return;
    sb.from('profiles').update({last_seen:new Date().toISOString()}).eq('id',me()).then(()=>{},()=>{});
    if(!F.chatWith)loadMsgs();
  };
  beat(); F.beat=setInterval(beat,45000);
}
function stopSocial(){
  if(F.rt){try{sb.removeChannel(F.rt);}catch(e){}F.rt=null;}
  if(F.beat){clearInterval(F.beat);F.beat=null;}
}
T.hooks.in.push(()=>{startSocial();loadQuests();loadShop();});
T.hooks.out.push(()=>{stopSocial();F.reqs=[];F.msgs=[];F.people={};F.blocked=new Set();F.find={q:'',rows:[],state:'idle'};updateBadge();Q.list=[];Q.prog={};SH.inv=new Set();T.setBadge('quests',false);render();renderQuests();renderShop();});
T.screens.friends={render:render,onShow:()=>{
  if(me()){loadFriends();loadMsgs();if(F.seg==='find')runFind();}
}};

/* ===================== quests ===================== */
const Q={list:[],prog:{},state:'idle'};
const todayKey=()=>new Date().toISOString().slice(0,10);
const qDay=q=>q.period==='daily'?todayKey():'1970-01-01';
const qProg=q=>Q.prog[q.id+'|'+qDay(q)]||null;
const REV_SVG='<svg viewBox="0 0 24 24" class="rvi"><path d="M12 21l-1.4-1.3C5.4 15.4 2 12.3 2 8.5 2 5.4 4.4 3 7.5 3c1.7 0 3.4.8 4.5 2.1C13.1 3.8 14.8 3 16.5 3 19.6 3 22 5.4 22 8.5c0 3.8-3.4 6.9-8.6 11.2L12 21z"/><path d="M12 8v6M9 11h6"/></svg>';
async function loadQuests(){
  if(!sb||!me())return;
  Q.state='loading'; if(S.tab==='quests')renderQuests();
  try{
    const [a,b]=await Promise.all([sb.from('quests').select('*'),sb.from('quest_progress').select('*').eq('user_id',me())]);
    if(a.error)throw a.error;
    Q.list=a.data||[]; Q.prog={}; (b.data||[]).forEach(r=>{Q.prog[r.quest_id+'|'+r.day]=r;}); Q.state='ok';
  }catch(e){Q.state='error';}
  T.setBadge('quests',Q.list.some(q=>{const p=qProg(q);return p&&p.progress>=q.target&&!p.claimed;}));
  renderQuests();
}
function resetText(){
  const n=new Date(), next=Date.UTC(n.getUTCFullYear(),n.getUTCMonth(),n.getUTCDate()+1), ms=next-n.getTime();
  const h=Math.floor(ms/3600000), m=Math.floor(ms%3600000/60000);
  return 'Daily quests reset in '+h+'h '+m+'m';
}
function questRow(q){
  const p=qProg(q), cur=Math.min(p?p.progress:0,q.target), claimed=!!(p&&p.claimed), done=cur>=q.target;
  const rw=`<span class="rws"><span class="rw"><i></i>+${q.reward}</span>${q.reward_revives?`<span class="rw" style="color:var(--good)">${REV_SVG}+${q.reward_revives}</span>`:''}</span>`;
  const btn=claimed?'<button class="btn xs ok" disabled>Claimed</button>':(done?`<button class="btn xs accent" data-claim="${esc(q.id)}">Claim</button>`:'');
  return `<div class="quest${done&&!claimed?' done':''}${claimed?' claimed':''}"><div class="qt"><b>${esc(q.title)}</b><span>${esc(q.description)}</span><div class="qbar"><i style="width:${Math.round(100*cur/q.target)}%"></i></div><small>${fmt(cur)} / ${fmt(q.target)}</small></div><div class="qr">${rw}${btn}</div></div>`;
}
function renderQuests(){
  const el=$('screen-quests'); if(!el)return;
  const sc=el.querySelector('.scroll'), top=sc?sc.scrollTop:0;
  let h='<div class="wrap"><div class="bar"><h1>Quests</h1><div class="bar-r"><span class="cslot">'+T.chipsHTML()+'</span></div></div><div class="scroll">';
  if(!me())h+=guestCard('Finish quests to earn coins and revives.');
  else if(Q.state==='loading'&&!Q.list.length)h+='<div class="empty">Loading quests</div>';
  else if(Q.state==='error')h+='<div class="empty">Could not load quests. <button class="chip" data-act="retryq">Try again</button></div>';
  else{
    const order=a=>{const p=qProg(a),d=p&&p.progress>=a.target,c=p&&p.claimed;return (c?2:(d?0:1));};
    const sorted=Q.list.slice().sort((a,b)=>order(a)-order(b)||b.reward-a.reward);
    const daily=sorted.filter(q=>q.period==='daily'), once=sorted.filter(q=>q.period==='once');
    h+=`<p class="reset" id="qReset">${esc(resetText())}</p><div class="label" style="margin-top:0">Daily</div><div class="stagger">${daily.map(questRow).join('')}</div><div class="label">One time</div><div class="stagger">${once.map(questRow).join('')}</div>`;
  }
  h+='</div></div>';
  if(el._h===h)return; el._h=h; el.innerHTML=h;
  const ns=el.querySelector('.scroll'); if(ns)ns.scrollTop=top;
}
async function claim(id,btn){
  btn.disabled=true;
  const r=await sb.rpc('claim_quest',{p_quest:id});
  if(r.error||!r.data){sfx('err');toast('Could not claim that.');btn.disabled=false;return;}
  S.profile.coins=r.data.coins; S.profile.revives=r.data.revives;
  const q=Q.list.find(x=>x.id===id), k=id+'|'+qDay(q);
  Q.prog[k]=Object.assign({progress:q.target},Q.prog[k],{claimed:true});
  sfx('coin'); const b=btn.getBoundingClientRect(); confetti(b.left+b.width/2,b.top+b.height/2,28);
  T.updateChips(); renderQuests();
  T.setBadge('quests',Q.list.some(x=>{const p=qProg(x);return p&&p.progress>=x.target&&!p.claimed;}));
  toast('+'+r.data.reward+' coins'+(r.data.reward_revives?' and '+r.data.reward_revives+(r.data.reward_revives>1?' revives':' revive'):''));
}
$('screen-quests').addEventListener('click',e=>{
  if(e.target.closest('[data-act="signin"]')){T.openAuth('in');return;}
  if(e.target.closest('[data-act="retryq"]')){loadQuests();return;}
  const b=e.target.closest('[data-claim]'); if(b)claim(b.dataset.claim,b);
});
setInterval(()=>{const r=$('qReset');if(r&&!document.hidden)r.textContent=resetText();},30000);
T.screens.quests={render:renderQuests,onShow:()=>{if(me())loadQuests();}};

/* ===================== shop ===================== */
const SH={items:[],inv:new Set(),state:'idle'};
const KIND_NAME={theme:'Themes',frame:'Avatar frames',banner:'Profile banners',badge:'Badges',title:'Titles'};
const REVIVE_PRICE=60;
async function loadShop(){
  if(!sb||!me())return;
  SH.state='loading'; if(S.tab==='shop')renderShop();
  try{
    const [a,b]=await Promise.all([sb.from('shop_items').select('*').order('sort'),sb.from('inventory').select('item_id').eq('user_id',me())]);
    if(a.error)throw a.error;
    SH.items=a.data||[]; SH.inv=new Set((b.data||[]).map(r=>r.item_id)); SH.state='ok';
    SH.items.forEach(i=>{S.items[i.id]=i;});
  }catch(e){SH.state='error';}
  renderShop();
}
function preview(it){
  const d=it.data||{};
  if(it.kind==='theme')return `<div class="sw" style="background:${esc(d.ground)}"><i style="left:14%;right:14%;top:14%;bottom:14%;border-radius:8px;background:${esc(d.board)}"></i><i style="left:24%;width:16%;top:26%;height:44%;border-radius:4px;background:${esc(d.tile)}"></i><i style="left:60%;width:16%;top:40%;height:30%;border-radius:4px;background:${esc(d.tile)}"></i><i style="left:14%;right:14%;bottom:14%;height:14%;background:${esc(d.accent)};border-radius:0 0 8px 8px"></i></div>`;
  if(it.kind==='frame')return avatar({frame:it.id,display_name:S.profile?S.profile.display_name:'?'},58);
  if(it.kind==='banner')return `<div style="width:100%;height:100%;background:${esc(d.bg)}"></div>`;
  if(it.kind==='badge')return `<span class="glyph big">${esc(d.glyph)}</span>`;
  return `<span class="ttl big">${esc(it.name)}</span>`;
}
function equippedId(kind){return kind==='theme'?(S.profile.theme||'teal'):S.profile[kind];}
function itemCard(it){
  const owned=it.price===0||SH.inv.has(it.id), eq=equippedId(it.kind)===it.id;
  let btn;
  if(!owned)btn=`<button class="btn accent" data-buy="${esc(it.id)}">Buy · ${it.price}</button>`;
  else if(eq)btn=it.kind==='theme'?'<button class="btn ok" disabled>Equipped</button>':`<button class="btn ok" data-unequip="${esc(it.kind)}">Remove</button>`;
  else btn=`<button class="btn" data-equip="${esc(it.id)}">Equip</button>`;
  return `<div class="item" data-card="${esc(it.id)}"><div class="pv">${preview(it)}</div><div class="nm">${esc(it.name)}</div>${btn}</div>`;
}
function renderShop(){
  const el=$('screen-shop'); if(!el)return;
  const sc=el.querySelector('.scroll'), top=sc?sc.scrollTop:0;
  let h='<div class="wrap"><div class="bar"><h1>Shop</h1><div class="bar-r"><span class="cslot">'+T.chipsHTML()+'</span></div></div><div class="scroll">';
  if(!me()||!S.profile)h+=guestCard('Spend coins on themes, frames, banners, badges and revives.');
  else if(SH.state==='loading'&&!SH.items.length)h+='<div class="empty">Loading the shop</div>';
  else if(SH.state==='error')h+='<div class="empty">Could not load the shop. <button class="chip" data-act="retrys">Try again</button></div>';
  else{
    h+=`<div class="revive-card"><div class="rv-big"><svg viewBox="0 0 24 24"><path d="M12 21l-1.4-1.3C5.4 15.4 2 12.3 2 8.5 2 5.4 4.4 3 7.5 3c1.7 0 3.4.8 4.5 2.1C13.1 3.8 14.8 3 16.5 3 19.6 3 22 5.4 22 8.5c0 3.8-3.4 6.9-8.6 11.2L12 21z"/><path d="M12 8v6M9 11h6"/></svg></div><div class="txt"><b>Revives</b><span>Keep a run going when you run out of lives. You have ${fmt(S.profile.revives||0)}.</span></div></div>`;
    h+=`<div class="buys">${[1,3,5].map(n=>`<button class="btn accent" data-revive="${n}">${n} for ${n*REVIVE_PRICE}</button>`).join('')}</div>`;
    ['theme','frame','banner','badge','title'].forEach(k=>{
      const list=SH.items.filter(i=>i.kind===k); if(!list.length)return;
      h+=`<div class="label">${KIND_NAME[k]}</div><div class="grid stagger">${list.map(itemCard).join('')}</div>`;
    });
  }
  h+='</div></div>';
  if(el._h===h)return; el._h=h; el.innerHTML=h;
  const ns=el.querySelector('.scroll'); if(ns)ns.scrollTop=top;
}
function pulseCard(id){
  const c=document.querySelector('[data-card="'+id+'"]'); if(c&&!T.reduceMotion()){c.classList.remove('pulse');void c.offsetWidth;c.classList.add('pulse');}
}
async function equip(kind,id,silent){
  const r=await sb.rpc('equip_item',{p_kind:kind,p_item:id});
  if(r.error){sfx('err');toast('Could not equip that.');return;}
  await T.refreshProfile(); T.applyProfileTheme(); renderShop(); T.renderMe(); T.updateChips();
  if(id)pulseCard(id);
  if(!silent)sfx('ok');
}
async function buy(id,btn){
  const it=SH.items.find(x=>x.id===id); if(!it)return;
  if(S.profile.coins<it.price){sfx('err');toast('Not enough coins. Quests give coins.');return;}
  btn.disabled=true;
  const r=await sb.rpc('buy_item',{p_item:id});
  if(r.error||typeof r.data!=='number'){sfx('err');toast(/not enough/i.test((r.error&&r.error.message)||'')?'Not enough coins.':'Could not buy that.');btn.disabled=false;return;}
  S.profile.coins=r.data; SH.inv.add(id); sfx('coin');
  const b=btn.getBoundingClientRect(); confetti(b.left+b.width/2,b.top+b.height/2,26);
  T.updateChips(); await equip(it.kind,id,true); toast('Bought '+it.name);
}
async function buyRevive(n,btn){
  if(S.profile.coins<n*REVIVE_PRICE){sfx('err');toast('Not enough coins. Quests give coins.');return;}
  btn.disabled=true;
  const r=await sb.rpc('buy_revive',{p_count:n});
  if(r.error||!r.data){sfx('err');toast('Could not buy that.');btn.disabled=false;return;}
  S.profile.coins=r.data.coins; S.profile.revives=r.data.revives; sfx('revive');
  const b=btn.getBoundingClientRect(); confetti(b.left+b.width/2,b.top+b.height/2,24);
  T.updateChips(); renderShop(); T.renderMe(); toast('+'+n+(n>1?' revives':' revive'));
}
$('screen-shop').addEventListener('click',e=>{
  if(e.target.closest('[data-act="signin"]')){T.openAuth('in');return;}
  if(e.target.closest('[data-act="retrys"]')){loadShop();return;}
  let b=e.target.closest('[data-buy]'); if(b){buy(b.dataset.buy,b);return;}
  b=e.target.closest('[data-equip]'); if(b){b.disabled=true;equip(S.items[b.dataset.equip].kind,b.dataset.equip);return;}
  b=e.target.closest('[data-unequip]'); if(b){b.disabled=true;equip(b.dataset.unequip,null);return;}
  b=e.target.closest('[data-revive]'); if(b)buyRevive(+b.dataset.revive,b);
});
T.screens.shop={render:renderShop,onShow:()=>{if(me())loadShop();}};

/* first paint for the new screens */
render(); renderQuests(); renderShop();
})();
