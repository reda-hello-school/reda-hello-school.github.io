/* مرسل إشعارات الويب — بيشتغل من GitHub Actions كل ٥ دقايق
   ١) إشعار للمعلمة لما الإدارة ترد عليها.
   ٢) إشعار للمعلمة لما تنزل رسالة عامة من الإدارة.
   ٣) إشعار للمعلمة لما ينزل تحديث جديد للتطبيق.
   ٤) إشعار للمعلمة لما الإدارة تنزّل تنبيه مهم (الإعلان).
   ٥) إشعار واحد مجمّع للإدارة: رسايل معلمات / الشات الجماعي / طلبات الخدمات.
   كل نوع بيتحكم فيه من إعدادات الإشعارات جوه التطبيق (rased.notifTypes). */
import webpush from 'web-push';
import crypto from 'node:crypto';
import fs from 'node:fs';

const BASE='https://rased-license.rased-app.workers.dev';
const FB='https://rased-presence-default-rtdb.europe-west1.firebasedatabase.app';
const FBKEY='AIzaSyCXsC6AQik_WyKTMrNHI4wsm3SAN-a2qZc';
const SITE='https://reda-hello-school.github.io/rased/version.json';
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
const STATE=process.env.PUSH_STATE||'push/state.json';
if(!PW||!VPUB||!VPRIV){ console.log('missing secrets pw='+(PW?1:0)+' pub='+(VPUB?1:0)+' priv='+(VPRIV?1:0)); process.exit(0); }
webpush.setVapidDetails('mailto:admin@rased.app', VPUB, VPRIV);
const DRY=process.env.DRYRUN==='1';
if(DRY){
  webpush.sendNotification=async(sub,payload)=>{ console.log('DRYRUN push ->',String(sub&&sub.endpoint||'').slice(0,48),payload); return {statusCode:201}; };
}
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
let changed=false, sent=0, dropped=0, skipped=0, seeded=false;
const admSubs=[];
const teacherSubs=[];
let newUser=0, newChat=0, newSvc=0;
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

  /* اشتراك المعلمة + الأنواع اللي فعّلتها */
  const subs=list.filter(m=>m.text.indexOf('__PUSH__')===0).map(m=>{
    try{
      const j=JSON.parse(m.text.slice(8));
      if(!j||!j.endpoint) return null;
      const ty=j.types||{};
      return {endpoint:j.endpoint, keys:j.keys, types:{
        reply:(ty.reply===0?0:1), bcast:(ty.bcast===0?0:1), upd:(ty.upd===0?0:1), alert:(ty.alert===0?0:1)
      }};
    }catch(e){ return null; }
  }).filter(Boolean);
  if(!subs.length) continue;
  const sub=subs[subs.length-1];
  teacherSubs.push({dev:dev, sub:sub, types:sub.types});

  /* رد الإدارة على المعلمة */
  if(sub.types.reply){
    const admins=list.filter(m=>m.from==='admin');
    if(admins.length){
      const lastAdm=admins[admins.length-1];
      const seen=Number(state[dev]||0);
      if(lastAdm.at>seen){
        if(firstRun){ state[dev]=lastAdm.at; changed=true; skipped++; }
        else{
          const payload=JSON.stringify({title:'رد جديد من الإدارة', body:'وصل رد على رسالتك — افتح رصد تشوفه', url:'./', tag:'rased-reply', kind:'reply'});
          try{
            await webpush.sendNotification(sub,payload,{TTL:3600});
            sent++; state[dev]=lastAdm.at; changed=true;
            console.log('sent reply ->',dev);
          }catch(e){
            if(e&&(e.statusCode===404||e.statusCode===410)){ dropped++; state[dev]=lastAdm.at; changed=true; console.log('drop dead sub',dev); }
            else console.log('send fail',dev,String(e&&e.statusCode||e));
          }
        }
      }
    }
  }
}

/* الاشتراكات اللي بتتسجل على السيرفر (مش في الرسايل) */
try{
  const ps = await api('/admin/pushsubs', token);
  for (const x of (ps.subs||[])) {
    if (x.kind === 'admin') {
      if (!admSubs.some(a=>a.endpoint===x.endpoint)) admSubs.push({endpoint:x.endpoint, keys:x.keys, dev:x.deviceId});
    } else if (x.endpoint && !teacherSubs.some(t=>t.sub.endpoint===x.endpoint)) {
      teacherSubs.push({dev:x.deviceId, sub:{endpoint:x.endpoint, keys:x.keys, types:(x.types&&Object.keys(x.types).length?x.types:{reply:1,bcast:1,upd:1,alert:1})}});
    }
  }
}catch(e){ console.log('pushsubs skip'); }


/* ===== قراءة فايربيز: الشات الجماعي + الإعلان + طلبات الخدمات ===== */
let chatAdmMax=0, annTs=0, annText='', svcMax=0;
try{
  const au=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signUp?key='+FBKEY,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({returnSecureToken:true})});
  const aj=await au.json().catch(()=>null);
  if(!(aj&&aj.idToken)) console.log('fb auth fail', JSON.stringify(aj&&aj.error||aj).slice(0,200));
  if(aj&&aj.idToken){
    const g=async(p)=>{ const r=await fetch(FB+p+'?auth='+encodeURIComponent(aj.idToken)); return await r.json().catch(()=>null); };

    const chat=(await g('/chat'))||{};
    const all=Object.keys(chat).map(k=>chat[k]).filter(m=>m&&m.ts);
    const users=all.filter(m=>!m.adm);
    const adm=all.filter(m=>m.adm);
    if(users.length){
      const maxTs=users.reduce((a,m)=>Math.max(a,Number(m.ts)||0),0);
      const seen=Number(state['g']||0);
      if(!seen){ state['g']=maxTs; changed=true; seeded=true; }
      else if(maxTs>seen){ newChat=users.filter(m=>(Number(m.ts)||0)>seen).length; state['g']=maxTs; changed=true; }
    }
    if(adm.length) chatAdmMax=adm.reduce((a,m)=>Math.max(a,Number(m.ts)||0),0);

    const ann=(await g('/ann'))||{};
    if(ann&&ann.on&&ann.ts){ annTs=Number(ann.ts)||0; annText=String(ann.text||'').slice(0,120); }

    const svc=(await g('/svcc'))||{};
    const svcTs=[];
    Object.keys(svc||{}).forEach(u=>{
      const m=(svc[u]&&svc[u].m)||{};
      Object.keys(m).forEach(k=>{ const v=m[k]; if(v&&v.f==='u') svcTs.push(Number(v.ts)||Number(k)||0); });
    });
    if(svcTs.length) svcMax=svcTs.reduce((a,b)=>Math.max(a,b),0);
  }
}catch(e){ console.log('fb read fail',String(e&&e.message||e)); }
console.log('fb: chatAdmMax='+chatAdmMax+' annTs='+annTs+' svcMax='+svcMax);

/* ===== إرسال جماعي للمعلمات: رسالة عامة / تنبيه مهم / تحديث ===== */
const liveSubs=teacherSubs.filter(s=>s.sub&&s.sub.endpoint&&s.sub.keys&&s.sub.keys.auth&&s.sub.keys.p256dh);
const seenEp=new Set();
const targets=liveSubs.filter(s=>{ const ep=String(s.sub.endpoint); if(seenEp.has(ep)) return false; seenEp.add(ep); return true; });
console.log('teacher subs='+targets.length);

async function broadcast(kind, only, payload){
  const list=targets.filter(s=>((s.types||(s.sub&&s.sub.types)||{})[only]));
  if(!list.length) return 0;
  let n=0;
  for(const s of list){
    try{ await webpush.sendNotification(s.sub,payload,{TTL:3600}); n++; sent++; }
    catch(e){ if(e&&(e.statusCode===404||e.statusCode===410)) dropped++; else console.log('bc fail',s.dev,String(e&&e.statusCode||e)); }
  }
  return n;
}

if(chatAdmMax){
  const seen=Number(state['bcast']||0);
  if(!seen){ state['bcast']=chatAdmMax; changed=true; seeded=true; }
  else if(chatAdmMax>seen){
    if(firstRun){ state['bcast']=chatAdmMax; changed=true; seeded=true; }
    else{
      const n=await broadcast('bcast','bcast',JSON.stringify({title:'رسالة عامة من الإدارة', body:'الإدارة بعتت رسالة لكل المعلمات — افتح رصد', url:'./', tag:'rased-bcast', kind:'bcast'}));
      state['bcast']=chatAdmMax; changed=true;
      console.log('bcast sent='+n);
    }
  }
}

if(annTs){
  const seen=Number(state['ann']||0);
  if(!seen){ state['ann']=annTs; changed=true; seeded=true; }
  else if(annTs>seen){
    if(firstRun){ state['ann']=annTs; changed=true; seeded=true; }
    else{
      const body=annText?annText:'فيه تنبيه جديد من الإدارة — افتح رصد';
      const n=await broadcast('alert','alert',JSON.stringify({title:'تنبيه مهم من الإدارة', body:body, url:'./', tag:'rased-alert', kind:'alert'}));
      state['ann']=annTs; changed=true;
      console.log('alert sent='+n);
    }
  }
}

try{
  const vr=await fetch(SITE+'?t='+nowMs,{headers:{'cache-control':'no-cache'}});
  const vj=await vr.json().catch(()=>null);
  const build=String((vj&&vj.build)||'').replace(/^v/i,'');
  const num=parseInt(build,10)||0;
  if(num){
    const seen=Number(state['ver']||0);
    if(!seen){ state['ver']=num; changed=true; seeded=true; }
    else if(num>seen){
      if(firstRun){ state['ver']=num; changed=true; seeded=true; }
      else{
        const n=await broadcast('upd','upd',JSON.stringify({title:'تحديث جديد للتطبيق', body:'فيه إصدار جديد من رصد — افتح التطبيق عشان يتحمّل', url:'./', tag:'rased-upd', kind:'upd'}));
        state['ver']=num; changed=true;
        console.log('update push sent='+n+' build='+num);
      }
    }
  }
}catch(e){ console.log('version read fail',String(e&&e.message||e)); }

/* ===== إشعار واحد مجمّع للإدارة ===== */
if(svcMax){
  const seen=Number(state['svcc']||0);
  if(!seen){ state['svcc']=svcMax; changed=true; seeded=true; }
  else if(svcMax>seen){
    if(firstRun){ state['svcc']=svcMax; changed=true; seeded=true; }
    else{ newSvc=1; state['svcc']=svcMax; changed=true; }
  }
}

const total=newUser+newChat+newSvc;
console.log('admin subs='+admSubs.length+' newUser='+newUser+' newChat='+newChat+' newSvc='+newSvc);
const admTargets=[];
const seenEpA=new Set();
for(const s of admSubs){
  const ep=String(s&&s.endpoint||'');
  if(ep.indexOf('https://')!==0) continue;
  if(!s.keys||!s.keys.auth||!s.keys.p256dh) continue;
  if(seenEpA.has(ep)) continue;
  seenEpA.add(ep); admTargets.push(s);
}
if(total>0 && admTargets.length && !seeded){
  const lastAt=Number(state.admSentAt||0);
  if(nowMs-lastAt>4*60*1000){
    const parts=[];
    if(newUser) parts.push(newUser+' رسالة خاصة');
    if(newChat) parts.push(newChat+' في الشات الجماعي');
    if(newSvc) parts.push('طلب خدمة جديد');
    const body=(total===1?'حاجة جديدة على رصد — ':'جديد على رصد — ')+parts.join(' و ');
    const payload=JSON.stringify({title:'رسايل جديدة على رصد', body:body, url:'./', tag:'rased-adm', kind:'adm'});
    for(const s of admTargets){
      try{ await webpush.sendNotification(s,payload,{TTL:3600}); sent++; console.log('adm sent ->',s.dev); }
      catch(e){ if(e&&(e.statusCode===404||e.statusCode===410)){ dropped++; console.log('adm drop dead sub',s.dev); } else console.log('adm send fail',s.dev,String(e&&e.statusCode||e)); }
    }
    state.admSentAt=nowMs; changed=true;
  }
}

if(changed){ try{ fs.writeFileSync(STATE,JSON.stringify(state,null,1)); }catch(e){} }
console.log('done sent='+sent+' dropped='+dropped+' firstrun='+(firstRun?skipped:0));
