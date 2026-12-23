/* مرسل إشعارات الويب — بيشتغل من GitHub Actions كل ٥ دقايق
   ١) بيبعت للمعلمة إشعار لما يوصلها رد من الإدارة.
   ٢) بيبعت للإدارة إشعار واحد مجمّع لما معلمة تبعت رسالة (خاصة أو الشات الجماعي). */
import webpush from 'web-push';
import crypto from 'node:crypto';
import fs from 'node:fs';

const BASE='https://rased-license.rased-app.workers.dev';
const FB='https://rased-presence-default-rtdb.europe-west1.firebasedatabase.app';
const FBKEY='AIzaSyCXsC6AQik_WyKTMRNHI4wsm3SAN-a2qZc';
const PW=(process.env.ADMIN_PW||'').trim();
const VPUB=(process.env.RASED_VAPID_PUBLIC||process.env.VAPID_PUBLIC||'').replace(/\s+/g,'');

function rawPriv(s){
  s=String(s||'').replace(/\r/g,'').trim();
  if(!s) return '';
  if(/^[A-Za-z0-9_-]{43}$/.test(s)) return s;
  if(s.indexOf('BEGIN')>=0){
    try{ const d=crypto.createPrivateKey(s).export({format:'jwk'}).d; if(d) return d; }catch(e){}
  }
  const clean=s.replace(/[^A-Za-z0-9+/=_-]/g,'').replace(/-/g,'+').replace(/_/g,'/');
  let buf=null;
  try{ buf=Buffer.from(clean,'base64'); }catch(e){ buf=null; }
  if(buf&&buf.length===32) return buf.toString('base64url');
  if(buf){
    for(const type of ['sec1','pkcs8']){
      try{ const d=crypto.createPrivateKey({key:buf,format:'der',type}).export({format:'jwk'}).d; if(d) return d; }catch(e){}
    }
  }
  return '';
}
const VPRIV=rawPriv(process.env.VAPID_PRIVATE||'');
const STATE='push/state.json';
if(!PW||!VPUB||!VPRIV){ console.log('missing secrets pw='+(PW?1:0)+' pub='+(VPUB?1:0)+' priv='+(VPRIV?1:0)); process.exit(0); }
webpush.setVapidDetails('mailto:admin@rased.app', VPUB, VPRIV);
console.log('keys ok pub='+VPUB.length+' priv='+VPRIV.length);

if(process.env.KEYCHECK==='1'){ console.log('keycheck passed'); process.exit(0); }

const norm=m=>{
  m=m||{};
  const raw=(m.ts!=null?m.ts:(m.at!=null?m.at:0));
  const at=typeof raw==='number'?raw:(Date.parse(String(raw||''))||0);
  return {id:String(m.id||''), from:(m.from==='admin'?'admin':'user'),
          text:String(m.body!=null?m.body:(m.text!=null?m.text:'')), at:at};
};
const api=async(path,token,body)=>{
  const r=await fetch(BASE+path,{
    method: body?'POST':'GET',
    headers: Object.assign({'content-type':'application/json'}, token?{'x-rsd-session':token}:{}),
    body: body?JSON.stringify(body):undefined
  });
  if(!r.ok) throw new Error(path+' '+r.status);
  return r.json();
};

let state={}, firstRun=false;
try{ state=JSON.parse(fs.readFileSync(STATE,'utf8')); }catch(e){ state={}; firstRun=true; }
let changed=false, sent=0, dropped=0, skipped=0;
const admSubs=[];
let newUser=0, newChat=0, seeded=false;
const nowMs=Date.now();

const login=await api('/admin/login',null,{password:PW,deviceId:'rased-push'});
const token=login.token||login.session;
if(!token){ console.log('login failed'); process.exit(1); }
console.log('login ok');

const msgs=await api('/admin/msgs',token);
const threads=(Array.isArray(msgs)?msgs:(msgs.threads||[]));
console.log('threads='+threads.length);

for(const t of threads){
  const dev=t.deviceId||t.dev;
  if(!dev) continue;
  let r;
  try{ r=await api('/admin/msg?deviceId='+encodeURIComponent(dev),token); }catch(e){ continue; }
  const list=((r&&r.messages)||[]).map(norm);

  /* اشتراكات الإدارة (علامة __PUSHADM__) */
  list.filter(m=>m.text.indexOf('__PUSHADM__')===0).forEach(m=>{
    try{ const j=JSON.parse(m.text.slice(11)); if(j&&j.endpoint) admSubs.push({endpoint:j.endpoint, keys:j.keys, dev:j.dev||dev}); }catch(e){}
  });

  /* رسايل المعلمات: عدّاد للإشعار المجمّع — أول مرة بنسجّل بس ومش بنبعت */
  const users=list.filter(m=>m.from==='user' && m.text.indexOf('__PUSH')!==0);
  if(users.length){
    const lastU=users[users.length-1];
    const k='u:'+dev, seen=Number(state[k]||0);
    if(!seen){ state[k]=lastU.at; changed=true; seeded=true; }
    else if(lastU.at>seen){
      newUser += users.filter(m=>m.at>seen).length;
      state[k]=lastU.at; changed=true;
    }
  }

  /* إشعار المعلمة لما يوصلها رد من الإدارة (زي الأول) */
  const subs=list.filter(m=>m.text.indexOf('__PUSH__')===0).map(m=>{
    try{ const j=JSON.parse(m.text.slice(8)); return {endpoint:j.endpoint, keys:j.keys}; }catch(e){ return null; }
  }).filter(Boolean);
  if(!subs.length) continue;
  const sub=subs[subs.length-1];
  const admins=list.filter(m=>m.from==='admin');
  if(!admins.length) continue;
  const lastAdm=admins[admins.length-1];
  const seen=Number(state[dev]||0);
  if(lastAdm.at<=seen) continue;
  if(firstRun){ state[dev]=lastAdm.at; changed=true; skipped++; continue; }
  const payload=JSON.stringify({title:'رد جديد من الإدارة', body:lastAdm.text.slice(0,140), url:'./', tag:'rased-msg'});
  try{
    await webpush.sendNotification(sub,payload,{TTL:3600});
    sent++;
    state[dev]=lastAdm.at; changed=true;
    console.log('sent ->',dev);
  }catch(e){
    if(e&&(e.statusCode===404||e.statusCode===410)){ dropped++; state[dev]=lastAdm.at; changed=true; console.log('drop dead sub',dev); }
    else console.log('send fail',dev,String(e&&e.statusCode||e));
  }
}

/* الشات الجماعي: رسايل المعلمات من قاعدة البيانات */
try{
  const au=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signUp?key='+FBKEY,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({returnSecureToken:true})});
  const aj=await au.json().catch(()=>null);
  if(aj&&aj.idToken){
    const cr=await fetch(FB+'/chat.json?auth='+encodeURIComponent(aj.idToken));
    const chat=(await cr.json().catch(()=>null))||{};
    const ms=Object.keys(chat).map(k=>chat[k]).filter(m=>m&&m.ts&&!m.adm);
    if(ms.length){
      const maxTs=ms.reduce((a,m)=>Math.max(a,Number(m.ts)||0),0);
      const seen=Number(state['g']||0);
      if(!seen){ state['g']=maxTs; changed=true; seeded=true; }
      else if(maxTs>seen){ newChat=ms.filter(m=>(Number(m.ts)||0)>seen).length; state['g']=maxTs; changed=true; }
    }
  }
}catch(e){ console.log('chat read fail',String(e&&e.message||e)); }

/* إشعار واحد مجمّع للإدارة */
const total=newUser+newChat;
console.log('admin subs='+admSubs.length+' newUser='+newUser+' newChat='+newChat);
const admTargets=[];
const seenEp=new Set();
for(const s of admSubs){
  const ep=String(s&&s.endpoint||'');
  if(ep.indexOf('https://')!==0) continue;
  if(!s.keys||!s.keys.auth||!s.keys.p256dh) continue;
  if(seenEp.has(ep)) continue;
  seenEp.add(ep); admTargets.push(s);
}
if(total>0 && admTargets.length && !seeded){
  const lastAt=Number(state.admSentAt||0);
  if(nowMs-lastAt>4*60*1000){
    const parts=[];
    if(newUser) parts.push(newUser+' رسالة خاصة');
    if(newChat) parts.push(newChat+' في الشات الجماعي');
    const body=(total===1?'رسالة جديدة من معلمة — ':'رسايل جديدة من معلمات — ')+parts.join(' و ');
    const payload=JSON.stringify({title:'رسايل جديدة على رصد', body:body, url:'./', tag:'rased-adm', renotify:true});
    for(const s of admTargets){
      try{ await webpush.sendNotification(s,payload,{TTL:3600}); sent++; console.log('adm sent ->',s.dev); }
      catch(e){ if(e&&(e.statusCode===404||e.statusCode===410)){ dropped++; console.log('adm drop dead sub',s.dev); } else console.log('adm send fail',s.dev,String(e&&e.statusCode||e)); }
    }
    state.admSentAt=nowMs; changed=true;
  }
}

if(changed){ try{ fs.writeFileSync(STATE,JSON.stringify(state,null,1)); }catch(e){} }
console.log('done sent='+sent+' dropped='+dropped+' firstrun='+(firstRun?skipped:0));
