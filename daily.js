import {todayKey,weekDay,dayShift} from './shared.js';
import {guideFor,validateDailyPlan,validateSettings} from './plan.js';
import {defaultPoetry} from './poetry.js';

const clone=x=>structuredClone(x);
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const text=(x,n=1000)=>typeof x==='string'&&x.length<=n;
const stamp=x=>Number.isSafeInteger(x)&&x>=0;
const own=(x,k)=>Object.prototype.hasOwnProperty.call(x,k);
const states=['open','complete','recovery-pending','recovered','adapted','empty'];
export function validCivilDate(day){if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return false;const n=new Date(day+'T12:00:00Z');return Number.isFinite(n.getTime())&&n.toISOString().slice(0,10)===day;}
export function initialDaily(){return {version:1,days:{},migrations:{}};}
function state(data){if(!data.daily)data.daily=initialDaily();return data.daily;}
function instant(now){return now instanceof Date?now.getTime():now;}
function allowed(data,day,now=Date.now()){
 if(!validCivilDate(day))throw Error('Fecha civil no válida.');
 if(day>todayKey(data.settings.zone,new Date(instant(now))))throw Error('No puedes acreditar actividades ni cierres de fechas futuras.');
 if(day<data.settings.startDate)throw Error('La fecha es anterior al inicio del programa.');
}
// Una migración previa puede haber quedado registrada sin importar la agenda.
// Solo una configuración válida permite preparar una jornada nueva.
export function hasDailyPlan(settings){
 const config=settings?.dailyPlan;
 return Boolean(config && validateDailyPlan(config) && config.activities.length &&
   config.activities.every(row=>!['__proto__','prototype','constructor'].includes(row.id)));
}

function pick(source,keys){
 return Object.fromEntries(keys.filter(k=>own(source,k)).map(k=>[k,clone(source[k])]));
}
const clockKeys=['start','end','cue'];
const activityKeys=['id','name','days',...clockKeys,'period','kind','minimum','target','plannedMode','physical','sharedBlock','sets','repetitions'];

// Proyección explícita: ninguna copia del plan puede agregar avisos, audios,
// datos del temporizador, respuestas o asociaciones de otro dispositivo.
export function planFields(source){
 if(!hasDailyPlan(source))throw Error('El archivo no contiene una lista diaria válida. Elige una copia de NEUROX con tu rutina.');
 const {dailyPlan:config}=source;
 const fields=pick(source,['zone','startDate','stageStarts','warmupMinutes']);
 if(source.guide?.goals!=null)fields.guide={goals:clone(source.guide.goals)};
 const dailyPlan={
  version:config.version,
  challenge:pick(config.challenge,['startDate','endDate']),
  activities:config.activities.map(item=>{
   const row=pick(item,activityKeys);
   if(item.dayTimes)row.dayTimes=Object.fromEntries(Object.entries(item.dayTimes).map(([key,time])=>[key,pick(time,clockKeys)]));
   return row;
  })
 };
 if(config.preparations)dailyPlan.preparations=config.preparations.map(row=>pick(row,['id','name','days',...clockKeys]));
 return {...fields,dailyPlan};
}

function withPlan(settings,source){
 const fields=planFields(source);
 if(fields.guide)fields.guide={...guideFor(settings),...fields.guide};
 const next={...settings,...fields};
 if(!validateSettings(next))throw Error('Revisa las fechas, los horarios, la zona y los objetivos del plan. Tus datos se conservan.');
 return next;
}

export function applyPlanFields(data,source,now=Date.now()){
 const settings=withPlan(data.settings,source);
 const next={settings,daily:clone(data.daily||initialDaily())};
 prepareToday(next,now);
 data.settings=settings;
 data.daily=next.daily;
}

export function recoverDailyPlan(data,candidates=[],now=Date.now()){
 if(hasDailyPlan(data.settings))return false;
 for(const candidate of candidates){
  const source=candidate?.settings??candidate?.data?.settings;
  if(!hasDailyPlan(source))continue;
  try{applyPlanFields(data,source,now);return true;}
  catch{ /* Una copia incompatible no impide revisar la siguiente. */ }
 }
 return false;
}

// La preparación comienza un minuto antes del bloque inicial compartido
// en días con actividad física. No mueve las actividades ni las alarmas.
export function routineStart(settings,day){
 if(!hasDailyPlan(settings)||!validCivilDate(day))return '';
 const n=weekDay(day);
 const am=settings.dailyPlan.activities.filter(row=>row.period==='morning'&&row.days.includes(n));
 const starts=am.map(row=>row.dayTimes?.[n]?.start??row.start).filter(Boolean).sort();
 if(!starts.length)return '';
 const first=starts[0];
 const shared=am.some(row=>row.sharedBlock&&(row.dayTimes?.[n]?.start??row.start)===first);
 if(!shared||!am.some(row=>row.physical)||first==='00:00')return first;
 const [h,m]=first.split(':').map(Number),minutes=h*60+m-1;
 return [Math.floor(minutes/60),minutes%60].map(x=>String(x).padStart(2,'0')).join(':');
}

function rows(data,day){
 const config=data.settings.dailyPlan;if(!hasDailyPlan(data.settings))return [];
 return config.activities.map(row=>{const item={...clone(row),...pick(row.dayTimes?.[weekDay(day)]||{},clockKeys)};delete item.dayTimes;
  return {...item,scheduled:day>=data.settings.startDate&&item.days.includes(weekDay(day)),criterion:item.plannedMode==='minimum'?item.minimum:(item.target||item.minimum),plannedMode:item.plannedMode==='minimum'?'minimum':'full'};
 });
}
function fresh(data,day,now){return {day,zone:data.settings.zone,agendaVersion:String(data.settings.dailyPlan?.version||'1'),snapshot:rows(data,day),answers:{},status:'open',poetry:null,reward:null,createdAt:instant(now),updatedAt:instant(now),closedAt:null,edits:[]};}
function evaluate(day){
 const scheduled=day.snapshot.filter(x=>x.scheduled),counts={scheduled:scheduled.length,yes:0,no:0,pending:0,rest:0,missing:[]};
 for(const row of scheduled){const answer=day.answers[row.id];const s=answer?.status||'pending';counts[s==='yes'?'yes':s==='no'?'no':s==='rest'?'rest':'pending']++;if(s==='pending')counts.missing.push(row.id);}
 return counts;
}
export function getDay(data,day){const value=data.daily?.days?.[day]||fresh(data,day,Date.now());return {...clone(value),evaluation:evaluate(value)};}
function repairable(day){
 return day?.snapshot?.length===0 && obj(day.answers) && !Object.keys(day.answers).length &&
   day.edits?.length===0 && !day.poetry && !day.reward && day.closedAt==null &&
   ['open','empty'].includes(day.status);
}
function repairSnapshot(data,day,now){
 const replacement=fresh(data,day.day,now);
 Object.assign(day,{snapshot:replacement.snapshot,zone:replacement.zone,agendaVersion:replacement.agendaVersion,status:'open',updatedAt:replacement.updatedAt});
}
function ensure(data,day,now){
 allowed(data,day,now);
 const d=state(data),existing=d.days[day];
 if(existing){
  if(repairable(existing)&&hasDailyPlan(data.settings))repairSnapshot(data,existing,now);
  return existing;
 }
 if(!hasDailyPlan(data.settings))throw Error('Aplica tu plan diario antes de comenzar la jornada.');
 return d.days[day]=fresh(data,day,now);
}
export function prepareToday(data,now=Date.now()){
 if(!hasDailyPlan(data.settings))return false;
 const day=todayKey(data.settings.zone,new Date(instant(now)));
 if(day<data.settings.startDate)return false;
 let changed=false;
 // Reponer únicamente instantáneas vacías de la época del plan, sin crear
 // fechas históricas inexistentes ni recalcular jornadas con respuestas.
 for(const [key,previous] of Object.entries(data.daily?.days||{})){
  if(key>=data.settings.startDate&&key<=day&&repairable(previous)){
   repairSnapshot(data,previous,now);
   changed=true;
  }
 }
 if(!data.daily?.days?.[day]){ensure(data,day,now);changed=true;}
 return changed;
}

export function snapshotDay(data,day,now=Date.now()){ensure(data,day,now);return getDay(data,day);}
export const daySnapshot=snapshotDay;
function choosePoem(data){
 const poems=data.settings.poetry?.poems||defaultPoetry().poems;
 const used=Object.values(data.daily?.days||{}).map(d=>d.poetry).filter(Boolean).sort((a,b)=>b.createdAt-a.createdAt);
 const old=Object.values(data.records||{}).map(r=>r.poetry).filter(Boolean).sort((a,b)=>b.selectedAt-a.selectedAt);
 const history=[...used.map(p=>({id:p.poem?.id,at:p.createdAt})),...old.map(p=>({id:p.poem?.id,at:p.selectedAt}))].sort((a,b)=>b.at-a.at);
 const counts=new Map(poems.map(p=>[p.id,history.filter(x=>x.id===p.id).length]));
 const least=Math.min(...counts.values()),candidates=poems.filter(p=>counts.get(p.id)===least);
 return clone(candidates.find(p=>p.id!==history[0]?.id)||candidates[0]);
}
function earn(data,day,now){
 if(day.reward){day.reward.eligible=true;return;}
 const all=[...Object.values(data.rewards||{}),...Object.values(data.daily.days).map(d=>d.reward).filter(Boolean)].sort((a,b)=>b.createdAt-a.createdAt);
 const topics=data.settings.guide?.rewardTopics||['un tema cultural documentado','una lectura breve','un recurso educativo'];
 const counts=new Map(topics.map(t=>[t,all.filter(r=>r.topic===t).length]));
 const candidates=[...topics].sort((a,b)=>counts.get(a)-counts.get(b));const topic=candidates.find(t=>t!==all[0]?.topic)||candidates[0];
 day.reward={id:'daily-'+day.day,origin:'daily',day:day.day,topic,prompt:'Investiga UN tema: '+topic+'. Propón una exploración breve de cinco a diez minutos que pueda guardarse para otro día. Cita fuentes reales y enlaces comprobables. Distingue hechos documentados, hipótesis y ficción; no inventes libros, sucesos ni conspiraciones. Señala los límites de lo que se sabe.',createdAt:Math.max(instant(now),(all[0]?.createdAt||0)+1),usedDay:null,eligible:true};
}
function reconcile(data,day,now){
 const e=evaluate(day);day.updatedAt=instant(now);
 if(day.reward)day.reward.eligible=false;
 if(!e.scheduled){day.status='empty';day.closedAt=null;return;}
 if(e.pending){day.status='open';day.closedAt=null;return;}
 day.closedAt=day.closedAt??instant(now);
 if(e.no){
  if(day.poetry?.state==='done'){day.status='recovered';earn(data,day,now);}
  else{day.status='recovery-pending';if(!day.poetry)day.poetry={id:'daily-poetry-'+day.day,state:'open',poem:choosePoem(data),targetMinutes:Math.min(3,Math.max(2,data.settings.poetry?.minutes||3)),oneLine:true,note:'',createdAt:instant(now),updatedAt:instant(now),completedAt:null};}
 }else if(e.rest){day.status='adapted';earn(data,day,now);}
 else{day.status='complete';earn(data,day,now);}
}
export function answerDay(data,day,id,status,opts={}){
 const now=opts.now??Date.now(),value=ensure(data,day,now),row=value.snapshot.find(x=>x.id===id);
 if(!row?.scheduled)throw Error('Esta actividad no estaba programada en la instantánea de ese día.');
 if(!['yes','no','rest','pending'].includes(status))throw Error('Respuesta no válida.');
 const mode=opts.mode??row.plannedMode;
 if(!['full','minimum'].includes(mode)||!text(opts.note??'',1200))throw Error('Detalle o modalidad no válidos.');
 if(status==='yes'&&mode==='minimum'&&row.plannedMode!=='minimum')throw Error('Ese mínimo es una alternativa, no la meta prevista. Regístralo sin acreditar la meta completa.');
 const answer={status,mode,note:opts.note||'',at:instant(now),minimumAlternative:mode==='minimum'&&row.plannedMode!=='minimum'};
 const old=value.answers[id]||null;if(old&&JSON.stringify({...old,at:0})===JSON.stringify({...answer,at:0}))return getDay(data,day);
 value.edits.push({at:instant(now),activityId:id,before:clone(old),after:clone(answer),previousResult:value.status});value.answers[id]=answer;value.updatedAt=instant(now);
 // Un pendiente reabre el día. Volver a contestarlo requiere otro cierre explícito.
 if(value.closedAt!=null&&value.status!=='open')reconcile(data,value,now);
 return getDay(data,day);
}
export function closeDay(data,day,now=Date.now()){
 const value=ensure(data,day,now);
 if(value.status==='open'&&!evaluate(value).pending)reconcile(data,value,now);
 return getDay(data,day);
}
export function updateDailyPoetry(data,day,values={}){
 const now=values.now??Date.now(),value=ensure(data,day,now),p=value.poetry;if(!p)throw Error('No hay un reto diario iniciado.');
 if(p.state==='done')return getDay(data,day);
 if(values.targetMinutes!==undefined){if(![2,3].includes(Number(values.targetMinutes)))throw Error('El reto breve dura dos o tres minutos.');p.targetMinutes=Number(values.targetMinutes);}
 if(values.oneLine!==undefined)p.oneLine=Boolean(values.oneLine);
 if(values.note!==undefined){if(!text(values.note,1200))throw Error('El detalle es demasiado largo.');p.note=values.note;}
 p.updatedAt=instant(now);value.updatedAt=instant(now);return getDay(data,day);
}
export function pauseDailyPoetry(data,day,now=Date.now()){const value=ensure(data,day,now);if(!value.poetry)throw Error('No hay reto que pausar.');if(value.poetry.state!=='done')value.poetry.state='paused';value.updatedAt=instant(now);return getDay(data,day);}
export function completeDailyPoetry(data,day,opts={}){
 const now=opts.now??Date.now(),value=ensure(data,day,now);if(!value.poetry)throw Error('Primero cierra las respuestas del día.');
 if(value.poetry.state==='done')return getDay(data,day);
 if(value.status!=='recovery-pending'||evaluate(value).pending)throw Error('Completa las respuestas y cierra el día antes de terminar la recuperación.');
 if(opts.minutes!==undefined&&(!Number.isFinite(Number(opts.minutes))||Number(opts.minutes)<=0||Number(opts.minutes)>1440))throw Error('Indica los minutos reales, mayores que cero.');
 updateDailyPoetry(data,day,{...opts,now});value.poetry.actualMinutes=opts.minutes===undefined?null:Number(opts.minutes);value.poetry.state='done';value.poetry.completedAt=instant(now);value.poetry.updatedAt=instant(now);reconcile(data,value,now);return getDay(data,day);
}
export function markDailyRewardUsed(data,day,usedDay=todayKey(data.settings.zone),now=Date.now()){
 allowed(data,usedDay,now);if(usedDay<day)throw Error('La recompensa no se puede usar antes del día que la originó.');const value=state(data).days[day],reward=value?.reward;
 if(!reward||!reward.eligible)throw Error('La recompensa de ese cierre no está disponible.');
 if(reward.usedDay){if(reward.usedDay!==usedDay)throw Error('Esta recompensa ya se utilizó.');return clone(reward);}
 const used=[...Object.values(data.rewards||{}),...Object.values(data.daily.days).filter(x=>x.day!==day).map(x=>x.reward).filter(Boolean)];
 if(used.some(x=>x.usedDay===usedDay))throw Error('Ya elegiste una exploración para esta fecha. Puedes guardar la otra para después.');
 reward.usedDay=usedDay;value.updatedAt=instant(now);return clone(reward);
}
export function summary(data,today=todayKey(data.settings.zone)){
 const c=data.settings.dailyPlan?.challenge;if(!c||!validCivilDate(c.startDate)||!validCivilDate(c.endDate))return {total:0,complete:0,recovered:0,adapted:0,withoutClosure:0,future:0,percent:0,startDate:null,endDate:null};
 const days=[];let cursor=c.startDate;while(cursor<=c.endDate&&days.length<3661){days.push(cursor);cursor=dayShift(cursor,1);}
 const counts={total:days.length,complete:0,recovered:0,adapted:0,withoutClosure:0,future:0,percent:0,startDate:c.startDate,endDate:c.endDate};
 for(const date of days){
  if(date>today){counts.future++;continue;}
  const d=data.daily?.days?.[date];
  if(!stamp(d?.closedAt)){counts.withoutClosure++;continue;}
  const e=evaluate(d);
  if(d.status==='complete'&&e.scheduled>0&&e.yes===e.scheduled)counts.complete++;
  else if(d.status==='recovered'||d.status==='adapted')counts[d.status]++;
  else counts.withoutClosure++;
 }
 counts.percent=counts.total?counts.complete/counts.total*100:0;return counts;
}
const poemIds=new Set(defaultPoetry().poems.map(p=>p.id));
const requiredText=(x,max)=>text(x,max)&&x.trim().length>0;
function validSnapshotPoem(p){
 return obj(p)&&poemIds.has(p.id)&&requiredText(p.title,120)&&Array.isArray(p.lines)&&p.lines.length>=4&&p.lines.length<=8&&p.lines.every(line=>requiredText(line,180)&&!/[\r\n]/.test(line))&&requiredText(p.translation,1200)&&Array.isArray(p.words)&&p.words.length===2&&p.words.every(w=>obj(w)&&requiredText(w.term,60)&&requiredText(w.meaning,240))&&(p.audioHash===null||typeof p.audioHash==='string'&&/^[a-f0-9]{64}$/.test(p.audioHash));
}
function validAnswer(a){return obj(a)&&['yes','no','rest','pending'].includes(a.status)&&['full','minimum'].includes(a.mode)&&text(a.note,1200)&&stamp(a.at)&&typeof a.minimumAlternative==='boolean';}
function validReward(r,day){return r===null||obj(r)&&r.origin==='daily'&&r.id==='daily-'+day&&r.day===day&&text(r.topic,200)&&r.topic.length>0&&text(r.prompt,4000)&&r.prompt.length>0&&stamp(r.createdAt)&&(r.usedDay===null||validCivilDate(r.usedDay))&&typeof r.eligible==='boolean';}
export function validateDailyData(data,now=Date.now()){
 const usedDays=new Set(Object.values(data.rewards||{}).map(r=>r.usedDay).filter(Boolean));
 const daily=data.daily;if(!obj(daily)||daily.version!==1||!obj(daily.days)||!obj(daily.migrations))return false;
 if(!Object.values(daily.migrations).every(x=>obj(x)&&stamp(x.at)))return false;
 for(const [key,d] of Object.entries(daily.days)){
  if(!obj(d)||key!==d.day||!validCivilDate(key)||typeof d.zone!=='string'||!text(d.agendaVersion,200)||!Array.isArray(d.snapshot)||d.snapshot.length>100||!obj(d.answers)||!states.includes(d.status)||!stamp(d.createdAt)||!stamp(d.updatedAt)||(d.closedAt!==null&&!stamp(d.closedAt))||!Array.isArray(d.edits)||!validReward(d.reward,key))return false;
  let today;try{today=todayKey(d.zone,new Date(instant(now)));}catch(_){return false;}if(key>today)return false;
  const ids=new Set();for(const row of d.snapshot){if(!obj(row)||typeof row.id!=='string'||!row.id||row.id.includes('|')||['__proto__','constructor','prototype'].includes(row.id)||ids.has(row.id)||!text(row.name,200)||!text(row.criterion,1000)||typeof row.scheduled!=='boolean'||!['full','minimum'].includes(row.plannedMode))return false;ids.add(row.id);}
  for(const [id,a] of Object.entries(d.answers)){const row=d.snapshot.find(r=>r.id===id);if(!row?.scheduled||!validAnswer(a)||a.status==='yes'&&a.mode==='minimum'&&row.plannedMode!=='minimum'||a.minimumAlternative!==(a.mode==='minimum'&&row.plannedMode!=='minimum'))return false;}
  if(!d.edits.every(e=>obj(e)&&stamp(e.at)&&ids.has(e.activityId)&&(e.before===null||validAnswer(e.before))&&validAnswer(e.after)&&states.includes(e.previousResult)))return false;
  const p=d.poetry;if(p!==null&&(!obj(p)||p.id!=='daily-poetry-'+key||!['open','paused','done'].includes(p.state)||!validSnapshotPoem(p.poem)||![2,3].includes(p.targetMinutes)||typeof p.oneLine!=='boolean'||!text(p.note,1200)||!stamp(p.createdAt)||!stamp(p.updatedAt)||(p.completedAt!==null&&!stamp(p.completedAt))||(p.actualMinutes!==undefined&&p.actualMinutes!==null&&(!Number.isFinite(p.actualMinutes)||p.actualMinutes<=0||p.actualMinutes>1440))||(p.state==='done')!==(p.completedAt!==null)))return false;
  const e=evaluate(d),expected=!e.scheduled?'empty':e.pending?'open':e.no?(p?.state==='done'?'recovered':'recovery-pending'):e.rest?'adapted':'complete';
  // Answers are allowed to remain open until the user explicitly closes the day.
  if(d.status!=='open'&&d.status!==expected)return false;
  if(['complete','recovered','adapted'].includes(d.status)&&(!d.reward?.eligible||d.closedAt===null))return false;
  if(!['complete','recovered','adapted'].includes(d.status)&&d.reward?.eligible)return false;
  if(d.reward?.usedDay){if(d.reward.usedDay>today||d.reward.usedDay<key||usedDays.has(d.reward.usedDay))return false;usedDays.add(d.reward.usedDay);}
 }
 return true;
}
