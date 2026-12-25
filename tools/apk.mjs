// عدّاد تحميل APK: أجهزة فريدة (apkdev/<dev>) + ضغطات (apk/<day>/<hour>/<id>)
const S = process.env.FB_SECRET;
if (!S) { console.error('FB_SECRET missing'); process.exit(1); }
const base = 'https://rased-presence-default-rtdb.europe-west1.firebasedatabase.app';
const tz = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);
const j = async (u) => (await fetch(u)).json();
const dev = await j(`${base}/apkdev.json?auth=${S}`);
const clicks = await j(`${base}/apk.json?auth=${S}`);
const devices = dev && typeof dev === 'object' ? Object.keys(dev) : [];
const byDay = {};
for (const d of devices) {
  for (const day of Object.keys((dev[d] || {}).days || {})) byDay[day] = (byDay[day] || 0) + 1;
}
let clickTotal = 0; const clicksByDay = {};
for (const day of Object.keys(clicks || {})) {
  let n = 0;
  for (const h of Object.keys(clicks[day] || {})) n += Object.keys(clicks[day][h] || {}).length;
  clicksByDay[day] = n; clickTotal += n;
}
console.log(JSON.stringify({
  devices_total: devices.length,
  devices_today: byDay[tz] || 0,
  devices_by_day: byDay,
  clicks_total: clickTotal,
  clicks_by_day: clicksByDay
}, null, 1));
