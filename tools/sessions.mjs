// تقرير الجلسات اليومي (خاص) — بيقرأ /sessions/<يوم> ويكتب CSV + ملخص
import fs from 'node:fs';

const DB='https://rased-presence-default-rtdb.europe-west1.firebasedatabase.app';
const TZ='Africa/Cairo';
const SECRET=process.env.FB_SECRET||'';
if(!SECRET) throw new Error('FB_SECRET missing');
const DAY=process.env.DAY||'';

function dayId(ts){
  const f=new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'});
  return f.format(new Date(ts)).replace(/-/g,'');
}
function hhmmss(ts){
  if(!ts) return '';
  return new Intl.DateTimeFormat('en-GB',{timeZone:TZ,hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date(ts));
}
const day=DAY||dayId(Date.now());
const res=await fetch(`${DB}/sessions/${day}.json?auth=${encodeURIComponent(SECRET)}`,{headers:{'cache-control':'no-store'}});
if(!res.ok) throw new Error('firebase read failed: '+res.status);
const raw=(await res.json())||{};

const rows=Object.keys(raw).map(function(sid){
  const v=raw[sid]||{};
  const s=typeof v.s==='number'?v.s:null;
  const e=typeof v.e==='number'?v.e:null;
  const ADM='klSnkS6lHieMh8r3hGUO62onw6M2';
  return {nick:(v.dev===ADM?'admin':(v.nick||'')), s:s, e:e, dur:e&&s?Math.round(((e-s)/60000)*10)/10:null};
}).filter(r=>r.s).sort((a,b)=>a.s-b.s);

const closed=rows.filter(r=>r.e);
const avg=closed.length?Math.round(closed.reduce((t,r)=>t+(r.dur||0),0)/closed.length):0;
const longest=closed.reduce((m,r)=>Math.max(m,r.dur||0),0);

const csv=['الاسم المستعار,البداية,النهاية,المدة (دقايق)']
  .concat(rows.map(r=>[r.nick,hhmmss(r.s),r.e?hhmmss(r.e):'لسه مفتوحة',r.dur===null?'':r.dur].join(',')))
  .join('\n');

fs.mkdirSync('/workspace/private',{recursive:true});
fs.writeFileSync(`/workspace/private/sessions-${day}.csv`,'\ufeff'+csv+'\n');
const summary={day, sessions:rows.length, closed:closed.length, open:rows.length-closed.length,
  avg_min:avg, longest_min:longest, generated_at:new Date().toISOString(), timezone:TZ};
fs.writeFileSync(`/workspace/private/sessions-${day}.summary.json`,JSON.stringify(summary,null,1)+'\n');
console.log(JSON.stringify(summary));
