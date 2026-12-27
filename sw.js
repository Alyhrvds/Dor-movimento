// Guarda só os arquivos do app (para abrir rápido). Dados nunca ficam em cache.
const V='dm-v11-30';
const ARQ=['./','index.html','app.js','calendar.js','calendar.css','tracking.js','tracking.css','touch.css','privacidade.html','dm-data.js','vendor/supabase.js','vendor/qrcode.js','hero.webp','icon-192.png','manifest.webmanifest'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(ARQ)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);
 if(e.request.method!=='GET'||u.origin!==location.origin||u.pathname==='/config.js')return;
 e.respondWith(fetch(e.request).then(r=>{const c=r.clone();caches.open(V).then(x=>x.put(e.request,c));return r;}).catch(()=>caches.match(e.request)));
});
