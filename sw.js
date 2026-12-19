const C='buste-paga-v5',SHELL=['./','index.html','manifest.webmanifest','icons/icon.svg','icons/apple-touch-icon.png','icons/icon-192.png','icons/icon-512.png','parser.js','pdf.min.js','pdf.worker.min.js'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(SHELL)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin&&!u.host.endsWith('gstatic.com')&&!u.host.endsWith('googleapis.com'))return;
 e.respondWith(fetch(e.request).then(r=>{if(r.ok&&(u.origin===location.origin||u.host.endsWith('gstatic.com')||u.host.endsWith('googleapis.com'))){const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp))}return r}).catch(()=>caches.match(e.request).then(r=>r||caches.match('./'))))});
