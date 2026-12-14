// La URL registrada por el icono antiguo puede terminar en ?version=0.3.2
// y estar sirviendo un programa nuevo. Preguntar al controlador por su código.
const version='0.3.5';
const scope=new URL('./',import.meta.url).href;
const workerURL=new URL('./sw.js',scope).href;
const sw=navigator.serviceWorker;
const content=document.getElementById('content');
const offline=document.getElementById('offline-status');
const checkButton=document.getElementById('check-update');
const panel=document.getElementById('update-status');
const message=panel.querySelector('p');
const applyButton=panel.querySelector('[data-apply-update]');
let app,registration,checking,available='',lastCheck=0;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));

function identify(worker){
  if(!worker)return Promise.resolve('');
  return new Promise(resolve=>{
    const channel=new MessageChannel();
    const finish=value=>{clearTimeout(timer);channel.port1.close();resolve(value);};
    const timer=setTimeout(()=>finish(''),1800);
    channel.port1.onmessage=e=>finish(e.data?.version||'');
    try{worker.postMessage({type:'neurox-version'},[channel.port2]);}
    catch{finish('');}
  });
}

function show(text,apply=false){
  panel.hidden=false;
  message.textContent=text;
  applyButton.hidden=!apply;
}
function announce(){
  if(!available)return;
  show('Versión '+available+' lista. Puedes abrirla cuando termines de editar.',true);
}
function moreRecent(candidate){
  if(!/^\d+\.\d+\.\d+$/.test(candidate))return false;
  const parts=version.split('.').map(Number);
  for(const [i,n] of candidate.split('.').map(Number).entries()){
    if(n!==parts[i])return n>parts[i];
  }
  return false;
}
async function inspectController(){
  const source=sw.controller;
  const actual=await identify(source);
  if(!source||source!==sw.controller)return '';
  if(actual===version)offline.textContent='Disponible sin conexión';
  if(moreRecent(actual)){available=actual;announce();}
  return actual;
}

async function register(){
  const reg=await sw.register(workerURL,{scope,updateViaCache:'none'});
  registration=reg;
  return reg;
}

async function check(manual=false){
  if(!sw||!app)return;
  if(available){announce();return;}
  if(!manual && (Date.now()-lastCheck<60000 || (sw.controller && document.visibilityState!=='visible')))return;
  if(manual)show('Buscando actualizaciones…');
  if(!checking){
    lastCheck=Date.now();
    checking=(async()=>{
      if(!registration||registration.active?.scriptURL!==workerURL)await register();
      else await registration.update();
      const limit=Date.now()+15000;
      const installing=registration.installing;
      while((registration.installing||registration.waiting||registration.active?.state==='activating')&&Date.now()<limit)await pause(150);
      const actual=await inspectController();
      if(available)return;
      if(installing?.state==='redundant')throw Error('No se pudo verificar la descarga.');
      if(actual!==version||registration.installing||registration.waiting)throw Error('Descarga en curso.');
    })().finally(()=>{checking=null;});
  }
  try{
    await checking;
    if(manual && !available)show('NEUROX '+version+' está al día.');
  }catch{
    if(!sw.controller)offline.textContent='Sin copia sin conexión';
    if(manual && !available)show('No se pudo confirmar la actualización. Tu cuaderno sigue disponible. Vuelve a intentarlo con conexión.');
  }
}
panel.querySelector('[data-hide-update]').onclick=()=>{panel.hidden=true;};
applyButton.onclick=()=>{
  if(!available || !app)return;
  // Comprobación síncrona en el último instante y solo por petición del usuario.
  if(!app.canOpenUpdate()){
    show('Guarda tus cambios y termina las operaciones abiertas antes de actualizar. Tu borrador sigue aquí.',true);
    return;
  }
  location.reload();
};
checkButton.onclick=()=>check(true);
async function openApp(){
  const shared=await import('./shared.js');
  if(shared.VERSION!==version)throw Error('Hay archivos de dos versiones. Vuelve a abrir el mismo icono con conexión.');
  app=await import('./main.js');
  document.getElementById('build-version').textContent='v'+shared.VERSION;
  checkButton.disabled=!sw;
}
async function boot(){
  if(!sw){
    await openApp();offline.textContent='Sin copia sin conexión';return;
  }
  sw.addEventListener('controllerchange',()=>{inspectController().catch(()=>{});});
  // Una vista en uso nunca se recarga por el cambio del controlador.
  try{registration=await sw.getRegistration(scope);}catch{}
  const prior=sw.controller;
  if(prior && await inspectController()!==version){
    content.textContent='Preparando la actualización de NEUROX…';
    if(available){show('Hay una versión posterior disponible. Vuelve a abrir NEUROX.');return;}
    // La portada nueva llegó por red mientras seguía activo un controlador viejo.
    await register();
    const until=Date.now()+18000;
    while(await inspectController()!==version){
      if(Date.now()>=until||available){
        throw Error('No se pudo completar la actualización. Conserva el icono y vuelve a abrirlo con conexión.');
      }
      await pause(150);
    }
  }
  await openApp();
  if(!sw.controller)offline.textContent='Preparando la copia sin conexión';
  const resume=()=>{if(document.visibilityState==='visible')check();};
  document.addEventListener('visibilitychange',resume);
  window.addEventListener('pageshow',e=>{if(e.persisted)resume();});
  window.addEventListener('online',()=>{lastCheck=0;resume();});
  check();
}
boot().catch(error=>{
  content.setAttribute('aria-busy','false');
  const card=document.createElement('section');
  card.className='card';
  card.innerHTML='<h1>No se pudo abrir NEUROX</h1><p></p><button type="button" class="btn">Reintentar</button>';
  card.querySelector('p').textContent=error.message||'Comprueba la conexión sin borrar el almacenamiento de la aplicación.';
  card.querySelector('button').onclick=()=>location.reload();
  content.replaceChildren(card);
});
