// أرقام أجهزة رصد (خاصة) — بتقرأ /days من Firebase بمفتاح قاعدة البيانات من الخزنة،
// وبتكتب ملف محلي بره الموقع العام: /workspace/private/devices.json
import fs from 'node:fs';

const DB='https://rased-presence-default-rtdb.europe-west1.firebasedatabase.app';
const TZ='Africa/Cairo';
const KEEP_DAYS=30;
const SECRET=process.env.FB_SECRET||'';
if(!SECRET) throw new Error('FB_SECRET missing');

const OUT='/workspace/private/devices.json';

function dayId(ts){
  const f=new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'});
  return f.format(new Date(ts)).replace(/-/g,'');
}
function pretty(id){ return id.slice(0,4)+'-'+id.slice(4,6)+'-'+id.slice(6,8); }

const res=await fetch(`${DB}/days.json?auth=${encodeURIComponent(SECRET)}`,{headers:{'cache-control':'no-store'}});
if(!res.ok) throw new Error('firebase read failed: '+res.status);
const raw=(await res.json())||{};

const days=Object.keys(raw).filter(k=>/^\d{8}$/.test(k)).sort();
const seenEver=new Set();
const out=[];
for(const d of days){
  const devs=Object.keys(raw[d]||{});
  let returned=0;
  for(const dev of devs) if(seenEver.has(dev)) returned++;
  out.push({day:pretty(d), devices:devs.length, returned, new_devices:devs.length-returned});
  for(const dev of devs) seenEver.add(dev);
}
const today=dayId(Date.now());
const todayRow=out.find(r=>r.day===pretty(today)) || {day:pretty(today), devices:0, returned:0, new_devices:0};
const payload={
  generated_at:new Date().toISOString(),
  timezone:TZ,
  private:true,
  day:todayRow.day,
  today_devices:todayRow.devices,
  returned_devices:todayRow.returned,
  new_devices:todayRow.new_devices,
  total_devices_ever:seenEver.size,
  days:out.slice(-KEEP_DAYS)
};
fs.mkdirSync('/workspace/private',{recursive:true});
fs.writeFileSync(OUT,JSON.stringify(payload,null,1)+'\n');
console.log(JSON.stringify({day:payload.day,today:payload.today_devices,returned:payload.returned_devices,new:payload.new_devices,ever:payload.total_devices_ever}));
