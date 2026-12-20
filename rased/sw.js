const C='rased-v78';
/* الملفات اللي لازم تبقى على الجهاز من أول فتحة، عشان الأبلكيشن يفتح من غير نت */
const ASSETS=['./','./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png','./principal.jpg'];
self.addEventListener('install',e=>{
  e.waitUntil(
    caches.open(C).then(c=>Promise.all(ASSETS.map(u=>
      fetch(u,{cache:'reload'}).then(r=>{ if(r&&(r.ok||r.type==='opaque')) return c.put(u,r); }).catch(()=>{})
    ))).then(()=>self.skipWaiting())
  );
});
self.addEventListener('activate',e=>{ e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim())); });
self.addEventListener('message',e=>{ if(e.data&&e.data.type==='SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET') return;
  const isDoc=req.mode==='navigate'||(req.headers.get('accept')||'').includes('text/html');
  if(isDoc){
    /* الشبكة الأول، ولو مفيش نت نرجّع النسخة المحفوظة */
    e.respondWith(
      fetch(req).then(res=>{ const copy=res.clone(); caches.open(C).then(c=>c.put('./index.html',copy)).catch(()=>{}); return res; })
        .catch(()=>caches.match('./index.html').then(r=>r||caches.match('./')).then(r=>r||caches.match(req)))
    );
    return;
  }
  e.respondWith(caches.match(req).then(r=>r||fetch(req).then(res=>{ const copy=res.clone(); caches.open(C).then(c=>c.put(req,copy)).catch(()=>{}); return res; })));
});
