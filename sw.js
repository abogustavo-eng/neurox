// Cada entrega que cambie la aplicación debe usar una nueva revisión de caché.
const VERSION='0.3.4';
const PREFIX='neurox-app:'+encodeURIComponent(self.registration.scope)+':';
const CACHE=PREFIX+VERSION+'-r1';
const FILES=['./','./index.html','./styles.css','./arranque.js','./main.js','./shared.js','./store.js','./plan.js','./plan.css','./practice.js','./practice.css','./voices.js','./voices.css','./backup.js','./daily.js','./poetry.js','./record-edit.js','./manifest.webmanifest','./icon-192.png','./icon-512.png','./plantilla.js' ,'./apple-touch-icon.png','./apple-touch-icon-r1.png'];
const allowed=new Set(FILES.map(f=>new URL(f,self.registration.scope).href));
self.addEventListener('install',e=>{
  e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'reload'})))));
});
self.addEventListener('activate',e=>{
  e.waitUntil((async()=>{
    for (const key of await caches.keys()) {
      const oldMacCache = new URL(self.registration.scope).pathname==='/' && /^neurox-app-0\.[12]\.0-r\d+$/.test(key);
      if ((key.startsWith(PREFIX) && key!==CACHE) || oldMacCache) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('message',e=>{
  if(e.data?.type==='neurox-version'){e.ports[0]?.postMessage({version:VERSION});return;}
  if (e.data?.type!=='neurox-activate-alone' || e.data.version!==VERSION || !e.source?.id) return;
  e.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const local=windows.filter(client=>client.url.startsWith(self.registration.scope));
    if (local.length===1 && local[0].id===e.source.id) await self.skipWaiting();
  })());
});
self.addEventListener('fetch',e=>{
  const key=new URL(e.request.url);
  key.hash='';
  if (key.search==='?version='+VERSION) key.search='';
  if (e.request.method!=='GET' || !allowed.has(key.href)) return;
  e.respondWith(caches.open(CACHE).then(async c=>(await c.match(key.href))||fetch(e.request)));
});
