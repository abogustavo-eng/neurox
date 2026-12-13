// Este módulo se solicita con la versión en la URL para atravesar una caché anterior.
const version='0.2.1';
const workerURL=new URL('./sw.js?version='+version,import.meta.url).href;
const scope=new URL('./',import.meta.url).href;
const sw=navigator.serviceWorker;
const content=document.getElementById('content');
const offline=document.getElementById('offline-status');
const isCurrent=worker=>worker?.scriptURL===workerURL;

async function openApp() {
  const shared=await import('./shared.js');
  if (shared.VERSION!==version) throw new Error('El navegador aún entrega archivos de la versión anterior. Guarda tus cambios, cierra las pestañas de NEUROX y vuelve a abrir NEUROX con conexión.');
  await import('./main.js');
  document.getElementById('build-version').textContent='v'+shared.VERSION;
}
function showError(error) {
  content.setAttribute('aria-busy','false');
  const card=document.createElement('section');
  card.className='card';
  card.innerHTML='<h1>No se pudo abrir NEUROX</h1><p></p><button type="button" class="btn">Reintentar</button>';
  card.querySelector('p').textContent=error.message || 'Vuelve a abrir NEUROX con conexión para comprobar sus archivos.';
  card.querySelector('button').onclick=()=>location.reload();
  content.replaceChildren(card);
}
async function boot() {
  if (!sw) {
    await openApp();
    offline.textContent='Sin copia sin conexión';
    return;
  }
  let previous;
  try { previous=await sw.getRegistration(scope); }
  catch (error) { if (sw.controller) throw error; }
  const prior=sw.controller || previous?.active;
  const upgrading=prior && !isCurrent(prior);
  const syncStatus=()=>{
    if (isCurrent(sw.controller)) offline.textContent='Disponible sin conexión';
  };
  sw.addEventListener('controllerchange',syncStatus);
  if (!upgrading) {
    await openApp();
    syncStatus();
  } else {
    content.innerHTML='<section class="card"><h1>Actualizando el cuaderno</h1><p role="status">Guarda los borradores y cierra las otras pestañas de NEUROX. Deja esta abierta. La actualización continuará cuando sea la única.</p></section>';
  }
  try {
    const registration=await sw.register(workerURL,{scope,updateViaCache:'none'});
    if (!upgrading) return;
    while (!isCurrent(sw.controller)) {
      const waiting=registration.waiting;
      if (isCurrent(waiting)) waiting.postMessage({type:'neurox-activate-alone',version});
      if (!registration.installing && !waiting && !isCurrent(registration.active)) {
        throw new Error('No se pudo preparar la nueva caché. Cierra las demás pestañas de NEUROX, vuelve a abrir NEUROX con conexión e inténtalo de nuevo.');
      }
      await new Promise(resolve=>setTimeout(resolve,600));
    }
    await openApp();
    syncStatus();
  } catch (error) {
    if (upgrading) throw error;
    if (!isCurrent(sw.controller)) offline.textContent='Sin copia sin conexión';
  }
}
boot().catch(showError);
