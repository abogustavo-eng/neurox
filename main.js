import {language} from './plantilla.js';
import {read,change,getBlob} from './store.js';
import {renderToday,renderProgress,renderRewards} from './practice.js';
import {getDay} from './daily.js';
import {renderPlan} from './plan.js';
import {renderVoices,stopAudio} from './voices.js';
import {renderBackup} from './backup.js';
import {esc,icon,todayKey,weekDay} from './shared.js';

const routes={
  today:['Hoy','sun',renderToday],plan:['Mi plan','calendar',renderPlan],progress:['Progreso','chart',renderProgress],
  rewards:['Recompensas','bookmark',renderRewards],voices:['Voces y alarma','headphones',renderVoices],backup:['Copias de seguridad','archive',renderBackup]
};
const root=document.getElementById('content'), nav=document.getElementById('nav');
const sidebar=document.getElementById('sidebar'), menu=document.getElementById('menu');
let route, noticeTimer, sequence=0, channel, drawnDay;
const edited=new Set();
const draftNotice=document.createElement('aside');
draftNotice.className='draft-notice';
draftNotice.innerHTML='<p role="status"></p><button type="button" class="btn">Descartar borrador y actualizar</button>';
let heldForSession=false;

function rememberEdit(event) {
  if (event.target.matches('textarea:not([readonly]),select,input:not([type=file]):not([readonly])')) {
    edited.add(event.target);
  }
}
root.addEventListener('input',rememberEdit);
root.addEventListener('change',rememberEdit);
function hasDraft() {
  for (const field of edited) if (!root.contains(field)) edited.delete(field);
  return edited.size>0;
}
function deferRefresh(state) {
  heldForSession=Boolean(state.session && route!=='backup' &&
    (route!=='today' || ctx.data?.session?.id!==state.session.id));
  // También detiene una petición de reproducción que aún esté leyendo el archivo.
  if (state.session) stopAudio();
  draftNotice.querySelector('p').textContent=heldForSession
    ? 'Hay un bloque abierto en otra pestaña. Tu borrador sigue aquí. Podrás guardarlo cuando termine el bloque.'
    : ctx.data?.session && state.session?.id!==ctx.data.session.id
      ? 'El bloque de este borrador terminó o cambió en otra pestaña. Copia el texto que quieras conservar antes de actualizar la vista.'
      : 'Hay cambios guardados. Conservamos tu borrador en esta pestaña. Puedes guardarlo o cargar la última versión.';
  const dialog=root.querySelector('dialog[open]');
  if (dialog) dialog.prepend(draftNotice);
  else root.before(draftNotice);
}
draftNotice.querySelector('button').onclick=()=>{
  if (confirm('¿Descartar los cambios sin guardar de esta pantalla y cargar los datos actuales?')) refresh();
};
function blockHeldAction(e) {
  if (!heldForSession || draftNotice.contains(e.target) || e.target.closest('.pd-close')) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  flash('Termina el bloque en la otra pestaña para continuar aquí.');
}
root.addEventListener('click',blockHeldAction,true);
root.addEventListener('submit',blockHeldAction,true);
root.addEventListener('close',()=>{
  if (draftNotice.isConnected || heldForSession) queueMicrotask(()=>refresh({preserveDraft:true}));
},true);
function flash(message) {
  const n=document.getElementById('notice');n.textContent=message;
  clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>n.textContent='',6500);
}
function readableError(e) {
  return e?.name==='QuotaExceededError'?'El navegador no tiene espacio para este cambio. Conserva una copia de tus datos.':e?.message||'El navegador no pudo completar la operación.';
}
function closeMenu() {sidebar.classList.remove('open');menu.setAttribute('aria-expanded','false');}
function go(target) {
  if(!Object.hasOwn(routes,target)) target='today';
  closeMenu();
  if(ctx.data?.session && !['today','backup'].includes(target)){
    flash('Termina el bloque de práctica para abrir esta sección.');target='today';
  }
  if(location.hash!=='#'+target){location.hash=target;return;}
  return refresh();
}
menu.innerHTML=icon('menu',18)+' Menú';
menu.onclick=()=>{menu.setAttribute('aria-expanded',String(sidebar.classList.toggle('open')));};
window.addEventListener('keydown',e=>{if(e.key==='Escape' && sidebar.classList.contains('open')){closeMenu();menu.focus();}});
document.addEventListener('click',e=>{if(!sidebar.contains(e.target))closeMenu();});
const ctx={root,data:null,day:'',dateLabel:'',save:fn=>save(fn),editAudio:(fn,payload)=>save(fn,true,payload),go,refresh,flash,getBlob};
async function save(fn,audio=false,payload) {
  try {
    ctx.data=await change(data=>{
      if (data.session && !['today','backup'].includes(route)) throw new Error('Hay un bloque abierto. Termínalo antes de guardar aquí.');
      fn(data);
    },audio,payload);
    channel?.postMessage(ctx.data.revision);
    return ctx.data;
  } catch(e) {const msg=readableError(e);flash(msg);throw new Error(msg);}
}

function failure(error) {
  root.innerHTML='<section class="card"><h1>No se pudo abrir NEUROX</h1><p>'+esc(readableError(error))+'</p><button class="btn" id="retry">Volver a intentar</button></section>';
  document.getElementById('retry').onclick=refresh;
  root.setAttribute('aria-busy','false');
}
async function refresh({preserveDraft=false}={}) {
  const seq=++sequence;
  try{
    const state=await read();
    if (seq!==sequence) return;
    if (preserveDraft && hasDraft()) {
      deferRefresh(state);
      return;
    }
    draftNotice.remove();
    edited.clear();
    heldForSession=false;
    let dest=location.hash.slice(1);
    if (!Object.hasOwn(routes,dest)) dest='today';
    if(state.session && !['today','backup'].includes(dest)) {
      dest='today';history.replaceState(null,'','#today');flash('Tu bloque sigue abierto.');
    }
    const moved=route!==dest;
    stopAudio();route=dest;
    const {zone,name}=state.settings;
    ctx.data=state;ctx.day=todayKey(zone);drawnDay=ctx.day;
    ctx.dateLabel=new Intl.DateTimeFormat(language,{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:zone}).format(new Date());
    document.title=routes[dest][0]+' · NEUROX';
    document.getElementById('crumb').textContent=routes[dest][0];
    document.getElementById('zone').innerHTML=icon('globe',14)+esc(zone);
    document.getElementById('avatar').textContent=Array.from(name)[0]?.toLocaleUpperCase('es')||'·';
    nav.innerHTML=Object.entries(routes).map(([key,[label,symbol]],index)=>
      (index===0?'<span class="nav-label">Práctica</span>':index===3?'<span class="nav-label second">Mi biblioteca</span>':'')+
      '<a class="nav-link" href="#'+key+'"'+(route===key?' aria-current="page"':'')+'>'+icon(symbol,19)+esc(label)+'</a>').join('');
    nav.querySelectorAll('a').forEach(link=>link.onclick=e=>{e.preventDefault();go(link.hash.slice(1));});
    await routes[dest][2](ctx);
    root.setAttribute('aria-busy','false');
    if(moved){closeMenu();window.scrollTo(0,0);root.focus({preventScroll:true});}
  } catch(e){if(seq===sequence) failure(e);}
}
// El mismo bloque puede agrupar varias tareas con hora compartida.
function remindersAt(data, day, minute) {
  if (data.settings.dailyPlan) {
    const {snapshot, answers} = getDay(data, day);
    return snapshot.filter(item => item.scheduled && !item.cue && item.start === minute
      && (!answers[item.id] || answers[item.id].status === 'pending'));
  }
  const slot = data.settings.plan.find(item => item.track && item.days.includes(weekDay(day))
    && item.start === minute && !data.records[day + '|' + item.id]);
  return slot ? [slot] : [];
}

let lastReminder='';
function reconcileDay() {
  if (!ctx.data || ctx.data.session || document.visibilityState!=='visible') return;
  const s=ctx.data.settings, now=new Date(), day=todayKey(s.zone,now);
  if (day!==drawnDay && ['today','progress','rewards','plan','backup'].includes(route)) {
    refresh({preserveDraft:true});
    return;
  }
  if (route!=='today' || !s.panelReminders || day<s.startDate || root.querySelector('dialog[open]')) return;
  const minute=new Intl.DateTimeFormat('en-GB',{timeZone:s.zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);
  const key=day+'|'+minute;
  if (lastReminder===key) return;
  const due=remindersAt(ctx.data,day,minute);
  if (due.length) {
    lastReminder=key;
    flash('Aviso con Hoy abierto · '+minute+' · '+due.map(item=>item.name).join(' · '));
  }
}
window.addEventListener('hashchange',refresh);
window.addEventListener('neurox-message',e=>flash(e.detail));
window.addEventListener('unhandledrejection',e=>flash(readableError(e.reason)));
window.addEventListener('pagehide',stopAudio);
window.addEventListener('pageshow',e=>{if(e.persisted) refresh({preserveDraft:true});});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible') reconcileDay();});
setInterval(reconcileDay,10000);
if ('BroadcastChannel' in window) {
  channel=new BroadcastChannel('neurox-data');
  channel.onmessage=e=>{if (e.data>=(ctx.data?.revision??0)) refresh({preserveDraft:true});};
}
refresh();
