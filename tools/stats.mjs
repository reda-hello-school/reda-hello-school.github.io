// بيجمع عدّ الأجهزة الفريدة لكل ساعة (بتوقيت القاهرة UTC+2) ويكتب rased/stats.json
import fs from 'node:fs';

const NS='reda-hello-school.github.io';
const BASE='https://abacus.jasoncameron.dev';
const TZ_OFFSET=2*3600*1000;

const pad=n=>String(n).padStart(2,'0');
function dayKeys(ts){
  const d=new Date(ts+TZ_OFFSET);
  const y=d.getUTCFullYear(), m=pad(d.getUTCMonth()+1), day=pad(d.getUTCDate());
  const keys=[];
  for(let h=0;h<24;h++) keys.push('d1-h-'+y+m+day+pad(h));
  return {day:`${y}-${m}-${day}`, keys};
}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let calls=0;
async function readKey(k){
  for(let attempt=0;attempt<3;attempt++){
    try{
      calls++;
      if(calls%20===0) await wait(4000);          /* حد الخدمة ٣٠ طلب في ١٠ ثواني */
      const r=await fetch(`${BASE}/get/${NS}/${k}`,{headers:{'cache-control':'no-store'}});
      await wait(120);
      if(r.status===404) return 0;
      if(!r.ok) throw new Error('http '+r.status);
      const j=await r.json();
      return typeof j.value==='number'?j.value:0;
    }catch(e){
      await wait(1200);
    }
  }
  return null;                       // مش عارفين — بنسيبها null بدل ما نكتب صفر غلط
}

const now=Date.now();
const today=dayKeys(now), yesterday=dayKeys(now-24*3600*1000);
const hours=[];
let total=0, unknown=0;
for(let h=0;h<24;h++){
  const v=await readKey(today.keys[h]);
  if(v===null) unknown++;
  hours.push({hour:h, count:v});
  if(v) total+=v;
}
const yTotal=(await Promise.all(yesterday.keys.map(readKey))).reduce((a,b)=>a+(b||0),0);
const known=hours.filter(x=>x.count!==null);
const peak=known.length?known.reduce((a,b)=>(b.count>a.count?b:a),known[0]):null;

const out={
  generated_at:new Date(now).toISOString(),
  timezone:'Africa/Cairo (UTC+2)',
  day:today.day,
  hours,
  total_today:total,
  peak: peak?{hour:peak.hour,count:peak.count}:null,
  yesterday:{day:yesterday.day,total:yTotal},
  unknown_hours:unknown
};
fs.mkdirSync('rased',{recursive:true});
fs.writeFileSync('rased/stats.json',JSON.stringify(out,null,1)+'\n');
console.log(JSON.stringify({day:out.day,total_today:out.total_today,peak:out.peak,yesterday:yTotal,unknown_hours:unknown}));
