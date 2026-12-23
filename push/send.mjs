/* مرسل إشعارات الويب — بيشتغل من GitHub Actions كل ٥ دقايق
   بيقرأ رسايل الإدارة من بانل رصد، ويبعت Web Push لكل جهاز مسجّل اشتراكه. */
import webpush from 'web-push';
import crypto from 'node:crypto';
import fs from 'node:fs';

const BASE='https://rased-license.rased-app.workers.dev';
const PW=(process.env.ADMIN_PW||'').trim();
const VPUB=(process.env.RASED_VAPID_PUBLIC||process.env.VAPID_PUBLIC||'').replace(/\s+/g,'');

/* المفتاح الخاص ممكن يكون: 43 حرف base64url، أو PEM، أو DER بصيغة base64.
   web-push بيقبل الشكل الأول بس، فبنحوّل أي شكل ليه. */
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
  const subs=list.filter(m=>m.text.indexOf('__PUSH__')===0).map(m=>{
    try{ const j=JSON.parse(m.text.slice(8)); return {endpoint:j.endpoint, keys:j.keys}; }catch(e){ return null; }
  }).filter(Boolean);
  if(!subs.length) continue;
  const sub=subs[subs.length-1];                 /* آخر اشتراك للجهاز */
  const admins=list.filter(m=>m.from==='admin');
  if(!admins.length) continue;
  const lastAdm=admins[admins.length-1];
  const seen=Number(state[dev]||0);
  if(lastAdm.at<=seen) continue;
  if(firstRun){ state[dev]=lastAdm.at; changed=true; skipped++; continue; }  /* أول تشغيل: نسجّل بس ومش بنبعت */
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
if(changed){ try{ fs.writeFileSync(STATE,JSON.stringify(state,null,1)); }catch(e){} }
console.log('done sent='+sent+' dropped='+dropped+' firstrun='+(firstRun?skipped:0));
