/* مرسل إشعارات الويب — بيشتغل من GitHub Actions كل ٥ دقايق
   بيقرأ رسايل الإدارة من بانل رصد، ويبعت Web Push لكل جهاز مسجّل اشتراكه. */
import webpush from 'web-push';
import fs from 'node:fs';

const BASE='https://rased-license.rased-app.workers.dev';
const PW=process.env.ADMIN_PW||'';
const VPUB=process.env.RASED_VAPID_PUBLIC||process.env.VAPID_PUBLIC||'';
let VPRIV=process.env.VAPID_PRIVATE||'';
if(VPRIV && VPRIV.indexOf('BEGIN')<0){            /* المفتاح متخزن base64 للـ DER → نرجّعه PEM */
  try{
    const b64=Buffer.from(VPRIV.trim(),'base64').toString('base64').match(/.{1,64}/g).join('\n');
    VPRIV='-----BEGIN EC PRIVATE KEY-----\n'+b64+'\n-----END EC PRIVATE KEY-----\n';
  }catch(e){}
}
const STATE='push/state.json';
if(!PW||!VPUB||!VPRIV){ console.log('missing secrets'); process.exit(0); }
webpush.setVapidDetails('mailto:admin@rased.app', VPUB, VPRIV);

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

let state={};
try{ state=JSON.parse(fs.readFileSync(STATE,'utf8')); }catch(e){ state={}; }
let changed=false, sent=0, dropped=0;

const login=await api('/admin/login',null,{password:PW,deviceId:'rased-push'});
const token=login.token||login.session;
if(!token){ console.log('login failed'); process.exit(1); }

const msgs=await api('/admin/msgs',token);
const threads=(Array.isArray(msgs)?msgs:(msgs.threads||[]));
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
  const payload=JSON.stringify({title:'رد جديد من الإدارة', body:lastAdm.text.slice(0,140), url:'./', tag:'rased-msg'});
  try{
    await webpush.sendNotification(sub,payload,{TTL:3600});
    sent++;
    state[dev]=lastAdm.at; changed=true;
    console.log('sent ->',dev);
  }catch(e){
    if(e&&(e.statusCode===404||e.statusCode===410)){ dropped++; console.log('drop dead sub',dev); }
    else console.log('send fail',dev,String(e&&e.statusCode||e));
  }
}
if(changed){ try{ fs.writeFileSync(STATE,JSON.stringify(state,null,1)); }catch(e){} }
console.log('done sent='+sent+' dropped='+dropped);
