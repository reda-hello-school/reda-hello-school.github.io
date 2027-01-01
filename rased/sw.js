const C='rased-v604';
const VAPID='BM4bIOA4lQxovENUiISalxKBgp_rxcWNWtophqw5EdKYicN2lOWFZXWbsLIDi9Cedc191sD2rPE7_eNSNvtTxFA';
function VU8(t){try{const e='='.repeat((4-t.length%4)%4),n=atob((t+e).replace(/-/g,'+').replace(/_/g,'/')),a=new Uint8Array(n.length);for(let i=0;i<n.length;i++)a[i]=n.charCodeAt(i);return a}catch(e){return null}}
/* الملفات اللي لازم تبقى على الجهاز من أول فتحة، عشان الأبلكيشن يفتح من غير نت */
const ASSETS=['./','./index.html','./manifest.webmanifest','./icon-192-v2.png','./icon-512-v2.png','./favicon-v2.ico','./icon-192-maskable-v2.png','./icon-512-maskable-v2.png','./apple-touch-icon-180-v2.png','./principal.jpg','./svc-app.webp','./apps/rased-splash.webp'];
self.addEventListener('install',e=>{
  e.waitUntil(
    caches.open(C).then(c=>Promise.all(ASSETS.map(u=>
      fetch(u,{cache:'reload'}).then(r=>{ if(r&&(r.ok||r.type==='opaque')) return c.put(u,r); }).catch(()=>{})
    ))).then(()=>self.skipWaiting())
  );
});
self.addEventListener('activate',e=>{
  e.waitUntil(
    caches.keys()
      .then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k))))
      .then(()=>self.clients.claim())
      /* بلّغ أي صفحة مفتوحة إن في نسخة جديدة، عشان تعيد تحميل نفسها */
      .then(()=>self.clients.matchAll({type:'window'}))
      .then(cs=>cs.forEach(c=>{ try{ c.postMessage({type:'RELOAD'}); }catch(_){} }))
  );
});
self.addEventListener('message',e=>{
  if(e.data&&e.data.type==='SKIP_WAITING') self.skipWaiting();
  /* فيديو الشرح: يتخزن على الجهاز بعد أول تشغيل عشان يشتغل من غير نت */
  if(e.data&&e.data.type==='CACHEVIDEO'&&e.data.url){
    const u=e.data.url;
    e.waitUntil(caches.open(C).then(c=>fetch(u,{cache:'reload'}).then(r=>{ if(r&&(r.ok||r.type==='opaque')) return c.put(u,r); }).catch(()=>{})));
  }
});
self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET') return;
  /* طلبات السيرفرات التانية (عدّاد الأجهزة وغيره) بتعدّي من غير كاش — عشان الأرقام تبقى حديثة والعدّ ما يتلغي */
  try{ if(new URL(req.url).origin!==self.location.origin) return; }catch(_){ return; }
  const isDoc=req.mode==='navigate'||(req.headers.get('accept')||'').includes('text/html');
  if(isDoc){
    /* الشبكة الأول ومن غير كاش HTTP خالص — الصفحة بتيجي جديدة كل مرة */
    e.respondWith(
      fetch(req,{cache:'no-store'}).then(res=>{ const copy=res.clone(); caches.open(C).then(c=>c.put('./index.html',copy)).catch(()=>{}); return res; })
        .catch(()=>caches.match('./index.html').then(r=>r||caches.match('./')).then(r=>r||caches.match(req)))
    );
    return;
  }
  e.respondWith(caches.match(req).then(r=>r||fetch(req).then(res=>{ const copy=res.clone(); caches.open(C).then(c=>c.put(req,copy)).catch(()=>{}); return res; })));
});
/* ===== Web Push: الإشعار بيوصل من غير ما التطبيق يكون مفتوح ===== */
self.addEventListener('push',function(e){
  let d={};
  try{ d=e.data?e.data.json():{}; }catch(err){ try{ d={body:e.data?e.data.text():''}; }catch(e2){ d={}; } }
  const title=d.title||'رصد الدرجات';
  const body=d.body||'عندك رسالة جديدة';
  const url=d.url||'./';
  const kind=d.kind||'msg';
  /* صوت واهتزاز: الإشعار بيطلع في قناة عالية الأهمية، والاهتزاز واضح، ويفضل على الشاشة لحد ما تتفتح */
  const vib=d.vibrate||[250,120,250,120,250];
  e.waitUntil(self.registration.showNotification(title,{
    body:body,
    icon:'./icon-192-v2.png',
    badge:'./icon-192-v2.png',
    tag:d.tag||('rased-'+kind),
    renotify:true,
    requireInteraction:true,
    silent:false,
    vibrate:vib,
    dir:'rtl',
    lang:'ar',
    timestamp:Date.now(),
    data:{url:url,kind:kind}
  }));
});

/* لو المتصفح بدّل الاشتراك لوحده: نسجّل الجديد ونبعته للسيرفر لما التطبيق يفتح */
self.addEventListener('pushsubscriptionchange',function(e){
  e.waitUntil((async function(){
    try{
      const k=VU8(VAPID);
      if(!k) return;
      await self.registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:k});
    }catch(err){}
  })());
});

/* ضغطة على الإشعار تفتح التطبيق على الشات */
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  const want=(e.notification&&e.notification.data&&e.notification.data.url)||'./';
  e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(cs=>{
    for(const c of cs){ try{ c.focus(); c.postMessage({type:'OPEN_CHAT'}); return; }catch(_){} }
    return self.clients.openWindow('./');
  }));
});
