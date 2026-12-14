import {language} from './plantilla.js';
import {read,change,getBlob} from './store.js';
import {renderToday,renderProgress,renderRewards,renderSession,hasPracticeDraft} from './practice.js';
import {getDay,hasDailyPlan} from './daily.js';
import {renderPlan} from './plan.js';
import {renderVoices,stopAudio} from './voices.js';
import {renderBackup,parseDailyPlan,applyDailyPlan} from './backup.js';
import {esc,icon,todayKey} from './shared.js';

const routes={
  today:['Hoy','sun',renderToday],session:['Mi práctica','clock',renderSession],
  plan:['Mi plan','calendar',renderPlan],progress:['Progreso','chart',renderProgress],
  rewards:['Recompensas','bookmark',renderRewards],voices:['Voces y alarma','headphones',renderVoices],
  backup:['Copias de seguridad','archive',renderBackup]
};
const root=document.getElementById('content'), nav=document.getElementById('nav');
const sidebar=document.getElementById('sidebar'), menu=document.getElementById('menu');
const banner=document.getElementById('practice-banner'), planFile=document.getElementById('daily-plan-file');
let route, noticeTimer, sequence=0, channel, drawnDay, importing=false, picker=null, writes=0;
const edited=new Set();
const draftNotice=document.createElement('aside');
draftNotice.className='draft-notice';
draftNotice.innerHTML='<p role="status"></p><button type="button" class="btn">Descartar borrador y actualizar</button>';
function rememberEdit({target}){
  if(target.matches('textarea:not([readonly]),select,input:not([type=file]):not([readonly])') &&
     !target.closest('[data-session-draft],[data-daily-answer]'))edited.add(target);
}
root.addEventListener('input',rememberEdit);
root.addEventListener('change',rememberEdit);
function hasDraft(){
  for(const field of edited)if(!root.contains(field))edited.delete(field);
  return edited.size>0 || Boolean(root.querySelector('dialog[open],#apply-import'));
}
// Los borradores del temporizador también cuentan al decidir si es seguro recargar.
export function canOpenUpdate(){
  return Boolean(ctx.data) && !hasDraft() && !importing && !picker && !writes &&
    !hasPracticeDraft(ctx.data.session);
}
function deferRefresh(){
  draftNotice.querySelector('p').textContent='La fecha o los datos cambiaron. Conservamos esta vista para que puedas terminar de editar.';
  const dialog=root.querySelector('dialog[open]');
  if(dialog)dialog.prepend(draftNotice);else root.before(draftNotice);
}
draftNotice.querySelector('button').onclick=()=>{
  if(confirm('¿Descartar los cambios sin guardar de esta pantalla y volver a Hoy?'))go('today',true);
};
root.addEventListener('close',()=>{
  if(draftNotice.isConnected)queueMicrotask(()=>refresh({preserveDraft:true}));
},true);

function flash(message){
  const n=document.getElementById('notice');n.textContent=message;
  clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>n.textContent='',6500);
}
function readableError(e) {
  return e?.name==='QuotaExceededError'?'El navegador no tiene espacio para este cambio. Conserva una copia de tus datos.':e?.message||'El navegador no pudo completar la operación.';
}
function closeMenu(){sidebar.classList.remove('open');menu.setAttribute('aria-expanded','false');}
function setRoute(dest,replace=false){
  if(location.hash==='#'+dest)return;
  history[replace?'replaceState':'pushState'](null,'','#'+dest);
}
function go(target,replace=false){
  if(!Object.hasOwn(routes,target))target='today';
  if(importing || picker){flash('Termina de elegir el archivo antes de cambiar de pantalla.');return;}
  if(!replace && hasDraft() && !confirm('¿Salir de esta pantalla sin guardar los cambios pendientes?'))return;
  closeMenu();setRoute(target,replace);return refresh();
}
menu.innerHTML=icon('menu',18)+' Menú';
menu.onclick=()=>menu.setAttribute('aria-expanded',String(sidebar.classList.toggle('open')));
window.addEventListener('keydown',e=>{if(e.key==='Escape' && sidebar.classList.contains('open')){closeMenu();menu.focus();}});
document.addEventListener('click',e=>{
  if(!sidebar.contains(e.target))closeMenu();
  if(e.defaultPrevented)return;
  const button=e.target.closest('[data-go],.brand,#nav a');
  if(button){e.preventDefault();go(button.dataset.go||button.hash.slice(1));return;}
  if(e.target.closest('[data-apply-plan]')){
    if(importing||picker||writes)return;
    if(root.querySelector('#apply-import')){flash('Cancela primero la vista previa de la copia.');return;}
    planFile.value='';planFile.click();
  }
});
const ctx={root,data:null,day:'',dateLabel:'',save:fn=>save(fn),editAudio:(fn,payload)=>save(fn,true,payload),
  go,refresh,flash,getBlob,importBusy:busy=>{importing=busy;}};

async function save(fn,audio=false,payload,options={}) {
  writes++;
  try {
    const state=await change(fn,audio,payload,options);
    ctx.data=state;
    channel?.postMessage(state.revision);
    return state;
  } catch(e) {const msg=readableError(e);flash(msg);throw new Error(msg);}
  finally{writes--;}
}

// iOS pasa a segundo plano al mostrar Archivos. No reemplazar el input de la selección.
document.addEventListener('click',e=>{if(e.target.matches('input[type=file]'))picker=e.target;},true);
for(const event of ['change','cancel'])document.addEventListener(event,e=>{if(picker===e.target)picker=null;},true);
planFile.addEventListener('change',async()=>{
  const file=planFile.files?.[0];planFile.value='';
  if(!file||importing)return;
  importing=true;
  const initial=JSON.stringify(ctx.data.settings);
  try{
    if(file.size>64*1024*1024)throw Error('El archivo es demasiado grande. Selecciona tu plan JSON de NEUROX.');
    const parsed=parseDailyPlan(await file.text());
    let message;
    await save(data=>{
      if(JSON.stringify(data.settings)!==initial)throw Error('Tu plan cambió en otra pestaña. Revisa el plan actual antes de intentarlo de nuevo.');
      message=applyDailyPlan(data,parsed);
    },false,null,{plan:true});
    importing=false;
    await go('today',true);
    window.scrollTo(0,0);
    flash(message);
  }catch(error){flash('Se conserva tu cuaderno. '+(error instanceof SyntaxError?'Elige un archivo JSON de NEUROX.':readableError(error)));}
  finally{importing=false;}
});

function failure(error){
  root.innerHTML='<section class="card"><h1>No se pudo abrir NEUROX</h1><p>'+esc(readableError(error))+'</p><button class="btn" id="retry">Volver a intentar</button></section>';
  document.getElementById('retry').onclick=()=>refresh();
  root.setAttribute('aria-busy','false');
}
function renderNav(state){
  const {zone,name}=state.settings;
  document.title=routes[route][0]+' · NEUROX';
  document.getElementById('crumb').textContent=routes[route][0];
  document.getElementById('zone').innerHTML=icon('globe',14)+esc(zone);
  document.getElementById('avatar').textContent=Array.from(name)[0]?.toLocaleUpperCase('es')||'·';
  nav.innerHTML=Object.entries(routes).map(([key,[label,symbol]],index)=>
    (index===0?'<span class="nav-label">Mi día</span>':key==='rewards'?'<span class="nav-label second">Mi biblioteca</span>':'')+
    '<a class="nav-link" href="#'+key+'"'+(route===key?' aria-current="page"':'')+'>'+icon(symbol,19)+esc(label)+'</a>').join('');
  banner.hidden=!state.session||route==='session';
  banner.innerHTML=banner.hidden?'':'<button type="button" data-go="session">'+icon('clock',17)+'<span>Mi práctica en curso</span><span aria-hidden="true"> — </span><strong>Continuar</strong>'+icon('chevron-right',16)+'</button>';
}
async function refresh({preserveDraft=false}={}){
  if(preserveDraft && (importing||picker||writes))return;
  const seq=++sequence;
  try{
    const state=await read();
    if(seq!==sequence)return;
    if(preserveDraft && (importing||picker||writes||hasDraft())){
      if(hasDraft())deferRefresh();
      return;
    }
    draftNotice.remove();edited.clear();
    let dest=location.hash.slice(1);
    if(!Object.hasOwn(routes,dest)){dest='today';setRoute(dest,true);}
    const moved=route!==dest;
    stopAudio();route=dest;
    const now=new Date(),zone=state.settings.zone;
    ctx.data=state;ctx.day=todayKey(zone,now);drawnDay=ctx.day;
    ctx.dateLabel=new Intl.DateTimeFormat(language,{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:zone}).format(now);
    renderNav(state);
    await routes[dest][2](ctx,state.session);
    if(seq!==sequence)return;
    root.setAttribute('aria-busy','false');
    if(moved){closeMenu();window.scrollTo(0,0);root.focus({preventScroll:true});}
  }catch(e){if(seq===sequence)failure(e);}
}
function remindersAt(data,day,minute){
  if(hasDailyPlan(data.settings)){
    const {snapshot,answers}=getDay(data,day);
    return snapshot.filter(item=>item.scheduled&&!item.cue&&item.start===minute&&(!answers[item.id]||answers[item.id].status==='pending'));
  }
  return [];
}
let lastReminder='';
function reconcileDay(resume=false){
  if(!ctx.data||document.visibilityState!=='visible'||importing||picker||writes)return;
  const s=ctx.data.settings,now=new Date(),day=todayKey(s.zone,now);
  if(resume||day!==drawnDay){
    if(hasDraft()){
      if(day!==drawnDay&&!draftNotice.isConnected)deferRefresh();
      return;
    }
    setRoute('today',true);refresh({preserveDraft:true});return;
  }
  if(route!=='today'||!s.panelReminders||day<s.startDate||root.querySelector('dialog[open]'))return;
  const minute=new Intl.DateTimeFormat('en-GB',{timeZone:s.zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);
  const key=day+'|'+minute;
  if(lastReminder===key)return;
  const due=remindersAt(ctx.data,day,minute);
  if(due.length){lastReminder=key;flash('Aviso con Hoy abierto · '+minute+' · '+due.map(item=>item.name).join(' · '));}
}
window.addEventListener('hashchange',()=>{
  if(location.hash==='#content'){setRoute(route||'today',true);root.focus();return;}
  if(importing||picker||(hasDraft()&&!confirm('¿Salir sin guardar los cambios pendientes?'))){setRoute(route||'today',true);return;}
  refresh();
});
window.addEventListener('neurox-message',e=>flash(e.detail));
window.addEventListener('unhandledrejection',e=>flash(readableError(e.reason)));
window.addEventListener('pagehide',stopAudio);
window.addEventListener('pageshow',e=>{if(e.persisted)reconcileDay(true);});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')reconcileDay(true);});
window.addEventListener('focus',()=>reconcileDay());
setInterval(reconcileDay,10000);
if('BroadcastChannel' in window){
  channel=new BroadcastChannel('neurox-data');
  channel.onmessage=e=>{if(e.data>=(ctx.data?.revision??0))refresh({preserveDraft:true});};
}
setRoute('today',true);refresh();
