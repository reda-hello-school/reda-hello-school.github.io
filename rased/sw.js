const C='rased-v28';
const ASSETS=['./manifest.webmanifest','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>{ e.waitUntil(caches.open(C).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())); });
self.addEventListener('activate',e=>{ e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim())); });
self.addEventListener('message',e=>{ if(e.data&&e.data.type==='SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET') return;
  const isDoc=req.mode==='navigate'||(req.headers.get('accept')||'').includes('text/html');
  if(isDoc){
    e.respondWith(fetch(req).then(res=>{ const copy=res.clone(); caches.open(C).then(c=>c.put('./index.html',copy)).catch(()=>{}); return res; }).catch(()=>caches.match('./index.html')));
    return;
  }
  e.respondWith(caches.match(req).then(r=>r||fetch(req).then(res=>{ const copy=res.clone(); caches.open(C).then(c=>c.put(req,copy)).catch(()=>{}); return res; })));
});
