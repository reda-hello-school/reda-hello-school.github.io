// عدّاد تحميلات APK: apk/<YYYY-MM-DD>/<HH>/<id> = timestamp
const S = process.env.FB_SECRET;
if (!S) { console.error('FB_SECRET missing'); process.exit(1); }
const base = 'https://rased-presence-default-rtdb.europe-west1.firebasedatabase.app';
const day = new Date().toISOString().slice(0, 10);
const tz = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10); // القاهرة تقريبًا
const j = async (u) => (await fetch(u)).json();
const all = await j(`${base}/apk.json?auth=${S}`);
let total = 0; const byDay = {};
if (all && typeof all === 'object') {
  for (const d of Object.keys(all)) {
    let n = 0;
    for (const h of Object.keys(all[d] || {})) n += Object.keys(all[d][h] || {}).length;
    byDay[d] = n; total += n;
  }
}
const hours = all && all[tz] ? Object.keys(all[tz]).sort().map(h => `${h}:${Object.keys(all[tz][h]).length}`) : [];
console.log(JSON.stringify({ today_utc: day, today_cairo: tz, today: byDay[tz] || 0, total, byDay, hours }, null, 1));
