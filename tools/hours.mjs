// تقرير تكرار الدخول (خاص) — بيقرأ /hours من Firebase بالمفتاح من الخزنة،
// وبيكتب /workspace/private/hours.json. آخر ٣ ساعات + تكرار الدخول + المدة لكل جهاز.
import fs from 'node:fs';

const DB='https://rased-presence-default-rtdb.europe-west1.firebasedatabase.app';
const TZ='Africa/Cairo';
const SPAN=3;
const SECRET=process.env.FB_SECRET||'';
if(!SECRET) throw new Error('FB_SECRET missing');
const OUT='/workspace/private/hours.json';

function hourKey(ts){
  const d=new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(ts)).replace(/-/g,'');
  const h=new Intl.DateTimeFormat('en-GB',{timeZone:TZ,hour:'2-digit',hour12:false}).format(new Date(ts));
  return d+h.slice(0,2);
}
const res=await fetch(`${DB}/hours.json?auth=${encodeURIComponent(SECRET)}`,{headers:{'cache-control':'no-store'}});
if(!res.ok) throw new Error('firebase read failed: '+res.status);
const raw=(await res.json())||{};

const now=Date.now();
const keys=[];
for(let i=SPAN-1;i>=0;i--) keys.push(hourKey(now-i*3600*1000));

const perHour=keys.map(k=>{
  const o=raw[k]||{};
  return {hour:k, devices:Object.keys(o).length};
});

const seen={};   // dev -> {hours:[], f:min, l:max}
for(const k of keys){
  const o=raw[k]||{};
  for(const dev of Object.keys(o)){
    const v=o[dev]||{};
    const f=typeof v.f==='number'?v.f:null, l=typeof v.l==='number'?v.l:null;
    if(f===null||l===null) continue;
    const e=seen[dev]||(seen[dev]={hours:[],f:f,l:l});
    e.hours.push(k);
    if(f<e.f) e.f=f;
    if(l>e.l) e.l=l;
  }
}
const devices=Object.keys(seen).map((dev,i)=>{
  const e=seen[dev];
  return {n:i+1, hours:e.hours.length, first:new Date(e.f).toISOString(), last:new Date(e.l).toISOString(),
          span_min:Math.round((e.l-e.f)/60000)};
}).sort((a,b)=>b.span_min-a.span_min);

const repeat=devices.filter(d=>d.hours>=2).length;
const avgSpan=devices.length?Math.round(devices.reduce((s,d)=>s+d.span_min,0)/devices.length):0;

const payload={
  generated_at:new Date().toISOString(),
  timezone:TZ,
  private:true,
  window_hours:keys,
  per_hour:perHour,
  devices_total:devices.length,
  repeat_devices:repeat,
  avg_span_min:avgSpan,
  devices
};
fs.mkdirSync('/workspace/private',{recursive:true});
fs.writeFileSync(OUT,JSON.stringify(payload,null,1)+'\n');
console.log(JSON.stringify({hours:perHour.map(h=>h.hour+':'+h.devices).join(' | '),devices:devices.length,repeat,avg_span_min:avgSpan}));
