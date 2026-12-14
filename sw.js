// La actualización entra también por sw.js?version=0.3.2. La versión es la
// de este programa, independientemente de la URL que registró el navegador.
const VERSION='0.3.5';
const SCOPE=self.registration.scope;
const PREFIX='neurox-app:'+encodeURIComponent(SCOPE)+':';
const CACHE=PREFIX+VERSION+'-r1';
// publicar.py calcula las huellas por separado para el Mac y el sitio público.
const HASHES={"./":"29bdb7524b7ca62bc8d82f5dde88ecdaeb4ee8820fa0d2af79bd45bbdf7f4c8e","apple-touch-icon-r1.png":"7f1ded86b4e1948d4fcf1503f628c84b78559c83e41381819090d059880c3a53","apple-touch-icon.png":"7f1ded86b4e1948d4fcf1503f628c84b78559c83e41381819090d059880c3a53","arranque.js":"ee84271e2048e935bf7dc3207b27d51c33393de9a6a9762ed9b516f7f7fc8b46","backup.js":"8b623f0b16d8a2bafe9e6af19b0a284dbbde0a77b5adfd4b51bf4503451c4a36","daily.js":"7c157c7f7e33aa3ff264536d777daa3185f1ad6e4e77bf05a2d5e758464057ee","icon-192.png":"573999437ee8b58a9f65bf053d0e8bfbf0576a7f426ecb2db32e756dcb2cc4f2","icon-512.png":"73d9f9fc6daf4c3d54dfec9b576e34f0062eece634f344b6dfc02c437120a99d","index.html":"29bdb7524b7ca62bc8d82f5dde88ecdaeb4ee8820fa0d2af79bd45bbdf7f4c8e","main.js":"11a663dd9c653c05cd54a459fdc40fb5b6bfe2bba30f578570dd88de03c9c2ba","manifest.webmanifest":"05957ee9c3bb34774253ec778bf432dfbec5a8cfb1bef7c6d281f1163f7a7193","plan.css":"77b065a2a8df05de1ffc2880ef7498b39492eb71972c100298e84b89a66a3179","plan.js":"12dcff1d5f88153c4c4ba2ed372e817ef7ad7e124bdc094a60a3b8aeae6b4cd9","plantilla.js":"7d50ec2f66a2c1dddf1a7f307783fed798fd60eea282287ffc332c8274a79138","poetry.js":"ac8b71ff68f3451022fcc3ec778980c5eaf5bdbd59adcfe85e1fec5e157c3d1e","practice.css":"a72f67a7f0377b9ec4c6761c7d8a7030904ce84fee785259992590d1fd54d955","practice.js":"f5f4e0571c3575e848617d42e26a04d5527ac0e84faf0e8a18236946a6d4a680","record-edit.js":"95ca8027b59f5c3c926f889a8486824d4ab9532e57d8ca75d414f04574cc8f72","shared.js":"483429cc47cc0972fa9a1cbb3f39e0730a95067821d457046349718c32f918e5","store.js":"0ffd2299474730bf4a4f861eddf2ba705ef4eba6b3fc8ee8f3fb4b63d3c409c8","styles.css":"d446571dfe7b78fc15e00d9c0aeebc4b508c57f014ba10de840bf96c6f2a8359","voices.css":"90c477301f468e2c755c40d508e9245ae38da55a5db97d045588f3e61bb43bac","voices.js":"90bda03b4bf056d2cb3e22f46237f38169001eab6e1a9b7cc82abe205ef3c495"};
const files=new Map(Object.keys(HASHES).map(name=>[new URL(name,SCOPE).href,name]));
const home=new URL('./',SCOPE).href;
const pinned=new Map();

async function matches(response,expected){
  if(!response?.ok || response.redirected || response.status!==200)return false;
  const digest=await crypto.subtle.digest('SHA-256',await response.clone().arrayBuffer());
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')===expected;
}

async function prepare(){
  if(!HASHES['./']||!HASHES['index.html']||!HASHES['arranque.js']||!HASHES['main.js'])throw Error('Faltan recursos de inicio');
  const target=await caches.open(CACHE);
  // Antes de activar, comprueba también que Pages no haya mezclado dos entregas.
  // Repetir la instalación bajo una URL estable reutiliza los bytes ya verificados.
  await Promise.all([...files].map(async ([url,name])=>{
    const expected=HASHES[name];
    if(await matches(await target.match(url),expected))return;
    const resource=new URL(url);
    resource.searchParams.set('nx',VERSION+'-'+expected.slice(0,12));
    const r=await fetch(resource.href,{cache:'no-store',redirect:'error',credentials:'same-origin'});
    if(!await matches(r,expected))throw Error('Entrega incompleta de '+name);
    await target.put(url,r);
  }));
  // El HTML antiguo no conoce la versión que está esperando. La aplicación
  // ya abierta conserva su documento, sus formularios y los módulos cargados.
  await self.skipWaiting();
}

self.addEventListener('install',event=>event.waitUntil(prepare()));
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    await self.clients.claim();
    // No borrar un paquete que aún sirva a una ventana anterior.
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    if(!windows.some(w=>w.url.startsWith(SCOPE))){
      for(const key of await caches.keys()){
        if(key!==CACHE && key.startsWith(PREFIX) && /^0\.\d+\.\d+-r\d+$/.test(key.slice(PREFIX.length))){
          await caches.delete(key);
        }
      }
    }
  })());
});

self.addEventListener('message',e=>{
  if(e.data?.type==='neurox-version')e.ports[0]?.postMessage({version:VERSION,cache:CACHE});
});

async function respond(event,url,navigation){
  const client=event.clientId;
  if(navigation){
    if(event.resultingClientId)pinned.set(event.resultingClientId,CACHE);
  }else if(client){
    // Si la descarga termina entre la lectura de un HTML antiguo y su
    // arranque, los scripts de ESE documento siguen usando su propio paquete.
    const requested=new URL(event.request.url).searchParams.get('version');
    if(requested===VERSION)pinned.set(client,CACHE);
    else if(/^\d+\.\d+\.\d+$/.test(requested||'')){
      const prior=(await caches.keys()).filter(k=>k.startsWith(PREFIX+requested+'-r')).sort().pop();
      if(prior)pinned.set(client,prior);
    }
    const old=pinned.get(client);
    if(old && old!==CACHE){
      const response=await caches.match(url,{cacheName:old});
      if(response)return response;
    }
  }
  const target=await caches.open(CACHE);
  const stored=await target.match(url);
  if(stored)return stored;
  // Si el sistema purgó una entrada, nunca sustituirla por un módulo de otra versión.
  const network=await fetch(url,{cache:'reload',redirect:'error'});
  if(!await matches(network,HASHES[files.get(url)]))return Response.error();
  await target.put(url,network.clone());
  return network;
}

self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const key=new URL(event.request.url);
  key.hash='';
  const navigation=event.request.mode==='navigate';
  if(navigation && (key.pathname===new URL(home).pathname || key.pathname===new URL('index.html',home).pathname)){
    key.search='';
  }else if(/^\?version=\d+\.\d+\.\d+$/.test(key.search))key.search='';
  if(files.has(key.href))event.respondWith(respond(event,key.href,navigation));
});
