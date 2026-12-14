import {esc,icon,VERSION} from './shared.js';
import {validateSettings,addNewSettings,guideFor} from './plan.js';
import {validatePracticeData,supportsSavedReward} from './practice.js';
import {read,readBeforeMigration,readBeforePlan} from './store.js';
import {initialDaily,validateDailyData,hasDailyPlan,validCivilDate,planFields,applyPlanFields,recoverDailyPlan} from './daily.js';
import {initialSequence,validSequence} from './voices.js';

const oldSettings=new WeakMap(),legacyCopies=new WeakSet();
const collections={records:'Prácticas',rewards:'Recompensas',reviews:'Revisiones'};
const sections={settings:'Plan y preferencias',alarmDays:'Días de alarma',session:'Sesión en curso',sequence:'Asociaciones de avisos nativos'};
const plain=v=>v!==null && typeof v==='object' && !Array.isArray(v);
const own=(obj,k)=>Object.prototype.hasOwnProperty.call(obj,k);
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (plain(value)) return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));
  return value;
}
const equal=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
function payload(d) {
  return {settings:{...(d.schema===1?addNewSettings(d.settings):d.settings),guide:guideFor(d.settings)},session:d.session,alarmDays:d.alarm.days,records:d.records,rewards:d.rewards,reviews:d.reviews,daily:d.daily||initialDaily(),sequence:d.sequence||initialSequence()};
}
export function exportData(data) {
  return {format:'NEUROX',schema:3,version:VERSION,exportedAt:new Date().toISOString(),data:payload(data)};
}
function readEnvelope(text) {
  const obj=JSON.parse(text,(k,v)=>{
    if (['__proto__','constructor','prototype'].includes(k)) throw new Error('La copia contiene una clave incompatible.');
    return v;
  });
  if (!plain(obj) || obj.format!=='NEUROX' || ![1,2,3].includes(obj.schema) || !plain(obj.data))
    throw new Error('Esta versión admite copias JSON de NEUROX con esquema 1, 2 o 3.');
  return obj;
}
// Este selector solo toma la rutina. Permite usar planes privados antiguos
// aunque su inventario de avisos o su historial ya no se use aquí.
export function parseDailyPlan(text){
 const {settings}=readEnvelope(text).data;
 if(!plain(settings)||!validCivilDate(settings.startDate)||!Array.isArray(settings.stageStarts)||typeof settings.zone!=='string')
   throw Error('Faltan las fechas o la zona horaria de tu plan diario.');
 return planFields(settings);
}
export function applyDailyPlan(data,parsed,now=Date.now()){
 applyPlanFields(data,parsed,now);
 const rows=data.settings.dailyPlan.activities;
 const count=day=>rows.filter(row=>row.days.includes(day)).length;
 const same=days=>days.every(day=>count(day)===count(days[0]));
 if(same([1,2,3])&&same([4,5,6,0]))
   return 'Plan aplicado: '+count(1)+' actividades de lunes a miércoles y '+count(4)+' de jueves a domingo';
 return 'Plan aplicado. Ya puedes consultar las actividades de hoy.';
}

export function parseBackup(text) {
  const obj=readEnvelope(text),d=obj.data;
  if(obj.schema<3)legacyCopies.add(d);
  if (obj.schema===1 && plain(d.settings)) {
    oldSettings.set(d,d.settings);
    d.settings=addNewSettings(d.settings);
  }
  const keys=obj.schema===3?[...Object.keys(sections),...Object.keys(collections),'daily']:[...Object.keys(sections).filter(k=>k!=='sequence'),...Object.keys(collections)];
  if (Object.keys(d).length!==keys.length || !keys.every(k=>own(d,k)) || !validateSettings(d.settings)
       || !Array.isArray(d.alarmDays) || new Set(d.alarmDays).size!==d.alarmDays.length
       || !d.alarmDays.every(n=>Number.isInteger(n)&&n>=0&&n<=6)
       || !Object.keys(collections).every(k=>plain(d[k])) || !validatePracticeData(d))
    throw new Error('Los campos, fechas o registros no corresponden al esquema esperado. Se conservan tus datos.');
  if(obj.schema<3){d.daily=initialDaily();d.sequence=initialSequence();}
  if(!validateDailyData(d)||!validSequence(d.sequence))throw new Error('Los cierres o asociaciones de voz de la copia no son válidos.');
  // An import never proves a native automation or transfers an audio file.
  d.sequence=normalizeSequence(d.sequence);
  return d;
}
function normalizeSequence(sequence){const result=structuredClone(sequence);for(const entry of Object.values(result.assignments)){entry.voiceId=null;entry.inspection=null;entry.configured=null;entry.tested=null;entry.note='Vuelve a asociar el audio original y a comprobar los avisos en este dispositivo.';}return result;}
function settingsToImport(incoming,local) {
  let prefs=oldSettings.has(incoming) ? addNewSettings(oldSettings.get(incoming),local.settings) : incoming.settings;
  if(legacyCopies.has(incoming))prefs={...local.settings,...prefs};
  // Las copias antiguas no guardaban las notas de plantilla. Conserva las del dispositivo.
  return Object.hasOwn(prefs,'guide') ? prefs : {...prefs,guide:guideFor(local.settings)};
}
export function preview(data,incoming) {
  const local=payload(data);
  const settings=settingsToImport(incoming,local);
  const rows=[];
  for (const [table,label] of Object.entries(collections)) {
    for (const [key,value] of Object.entries(incoming[table])) {
      const status=!own(local[table],key)?'new':equal(local[table][key],value)?'same':'conflict';
      rows.push({table,key,label,status});
    }
  }
  for (const [key,label] of Object.entries(sections)) {
    // La ausencia de sesión en la copia nunca termina una sesión local.
    if (key==='session' && incoming.session===null) continue;
    const value=key==='settings'?settings:incoming[key];
    const status=equal(local[key],value)?'same':local[key]===null?'new':'conflict';
    rows.push({table:null,key,label,status});
  }
  for(const [key,value] of Object.entries(incoming.daily.days)){const saved=local.daily.days[key];rows.push({table:'daily',key,label:'Cierre diario',status:!saved?'new':equal(saved,value)?'same':'conflict'});}
  const mergedMarkers={...local.daily.migrations,...incoming.daily.migrations};if(!equal(mergedMarkers,local.daily.migrations))rows.push({table:null,key:'dailyMigrations',label:'Ajuste de versión del plan',status:'new'});
  return rows;
}
function practiceName(records,key) {
  const r=records[key];
  return r ? '«'+r.name+'» del '+r.day.split('-').reverse().join('/') : key;
}
function prepareMerge(data,incoming,preferCopy,deferUsed,rows) {
  // Existing and imported records stay immutable while both options are previewed.
  const local=payload(data);
  const result={...local,records:{...local.records},rewards:{...local.rewards},reviews:{...local.reviews},daily:structuredClone(local.daily),sequence:structuredClone(local.sequence)};
  const notes=[],errors=[];
  for (const row of rows) {
    if (row.status==='same' || (row.status==='conflict' && !preferCopy)) continue;
    if(row.table==='daily'){
      const original=result.daily.days[row.key],copied=structuredClone(incoming.daily.days[row.key]);
      // A used reward is never erased or made available again by choosing another answer history.
      if(original?.reward?.usedDay){copied.reward=structuredClone(original.reward);copied.reward.eligible=['complete','recovered','adapted'].includes(copied.status);notes.push('Se conserva la trazabilidad de la recompensa ya utilizada del '+row.key+'.');}
      result.daily.days[row.key]=copied;
    }else if(row.key==='dailyMigrations')result.daily.migrations={...result.daily.migrations,...incoming.daily.migrations};
    else if (row.table) result[row.table][row.key]=incoming[row.table][row.key];
    else result[row.key]=row.key==='settings'?settingsToImport(incoming,local):incoming[row.key];
  }
  // Conservar preferencias locales no debe bloquear una rutina ausente,
  // ni confundir los marcadores de una copia anterior con una rutina válida.
  if(!hasDailyPlan(result.settings)&&hasDailyPlan(incoming.settings)){
    if(recoverDailyPlan(result,[incoming]))
      notes.push('Se añadirá el plan diario que falta en este dispositivo. Se conservan los avisos locales.');
    else errors.push('No se pudo validar el plan diario de la copia. Usa «Aplicar mi plan diario».');
  }
  if(!hasDailyPlan(result.settings)&&!own(local.daily.migrations,'prompt06'))
    delete result.daily.migrations.prompt06;
  if(local.session&&result.session!==local.session){
    result.session=local.session;
    notes.push('Tu sesión abierta en este dispositivo se conservará íntegra.');
  }
  const sessionKey=s=>s && s.day+'|'+s.habitId;
  if (result.session && result.records[sessionKey(result.session)] && result.session!==local.session) {
    notes.push('Se omitirá la sesión de la copia para '+practiceName(result.records,sessionKey(result.session))+', porque ya existe un registro. Podrás continuarla en el dispositivo de origen.');
    result.session=local.session;
  }
  if (result.session && result.records[sessionKey(result.session)])
    errors.push('Tienes una sesión abierta para '+practiceName(result.records,sessionKey(result.session))+'. Termina el bloque en Hoy y vuelve a seleccionar el archivo.');
  for (const key of Object.keys(result.rewards)) {
    const usedHere=local.rewards[key];
    if (usedHere?.usedDay && !equal(usedHere,result.rewards[key])) {
      result.rewards[key]=usedHere;
      notes.push('Se conservará la exploración ya utilizada para '+practiceName(result.records,key)+'.');
    }
    if (supportsSavedReward(result.records[key])) continue;
    if (own(local.rewards,key)) {
      errors.push('Cambiar el resultado de '+practiceName(result.records,key)+' dejaría sin práctica una recompensa guardada aquí. Elige conservar los datos de este dispositivo.');
    } else {
      notes.push('La propuesta de '+practiceName(result.records,key)+' quedará en el JSON original. La decisión que vas a conservar no da recompensa.');
      delete result.rewards[key];
    }
  }
  let overlaps=false;
  const byDay=new Map();
  for (const [key,reward] of Object.entries(result.rewards)) {
    if (reward.usedDay===null) continue;
    const day=reward.usedDay;
    const other=byDay.get(day);
    if (!other) { byDay.set(day,key); continue; }
    overlaps=true;
    // Each input file supports at most one exploration per day. Keep the
    // device's existing exploration when the two timelines disagree.
    const copied=local.rewards[key]?.usedDay===day ? other : key;
    const kept=copied===key ? other : key;
    byDay.set(day,kept);
    const label='El '+day.split('-').reverse().join('/')+' se usó «'+result.rewards[kept].topic+
      '» en este dispositivo y «'+result.rewards[copied].topic+'» en la copia.';
    if (deferUsed) {
      result.rewards[copied]={...result.rewards[copied],usedDay:null};
      notes.push(label+' La segunda propuesta quedará pendiente y la primera conservará la fecha de exploración.');
    } else {
      errors.push(label+' Para guardar ambos prompts, acepta dejar pendiente la propuesta de la copia.');
    }
  }
  const usedDates=new Map(Object.entries(result.rewards).filter(([,r])=>r.usedDay).map(([key,r])=>[r.usedDay,'práctica '+key]));
  for(const [day,closure] of Object.entries(result.daily.days)){const reward=closure.reward;if(!reward?.usedDay)continue;const previous=usedDates.get(reward.usedDay);if(previous)errors.push('Conflicto de exploraciones utilizadas el '+reward.usedDay+': '+previous+' y cierre diario '+day+'. No se borrarán sus trazas ni se importará esta combinación; conserva ambas copias y revisa qué cierre deseas conservar.');else usedDates.set(reward.usedDay,'cierre diario '+day);}
  if (!errors.length && (!validateSettings(result.settings) || !validatePracticeData(result) || !validateDailyData(result) || !validSequence(result.sequence)))
    errors.push('La combinación seleccionada contiene registros incompatibles. Conserva ambas copias y revisa los resultados en sus dispositivos de origen.');
  return {result,notes,errors,overlaps};
}
export function mergeBackup(data,incoming,preferCopy=false,deferUsed=false) {
  const {result,errors}=prepareMerge(data,incoming,preferCopy,deferUsed,preview(data,incoming));
  if (errors.length) throw new Error(errors.join(' '));
  for (const key of [...Object.keys(collections),'settings','session','daily','sequence']) data[key]=result[key];
  data.alarm.days=result.alarmDays;
}
function download(data,day,name='NEUROX-respaldo-',previous=false) {
  const exported=exportData(data);if(previous)exported.version='copia anterior a actualización';
  const content=JSON.stringify(exported,null,2);
  const url=URL.createObjectURL(new Blob([content],{type:'application/json'}));
  const a=document.createElement('a');
  a.href=url;a.download=name+day+'.json';
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export function renderBackup(ctx) {
  const root=ctx.root;
  root.innerHTML=`<header class="page-head"><div class="eyebrow">Biblioteca personal</div><h1>Copias de seguridad</h1><p>Traslada tu plan y tus registros entre navegadores y dispositivos.</p></header>
    <section class="card"><h2>Solo mi plan diario</h2>
    <p>Elige tu archivo JSON para aplicar la rutina, las fechas, la zona horaria y los objetivos. Se conservan tus respuestas, tus prácticas, la sesión abierta y tus voces.</p>
    <button type="button" class="btn primary" data-apply-plan>Aplicar mi plan diario</button>
    <button type="button" class="btn quiet" id="export-before-plan">Descargar copia anterior al plan</button></section>
    <div class="grid2"><section class="card"><div class="tile-icon">${icon('download')}</div><h2>Exportar mis datos</h2>
    <p>El archivo JSON incluye prácticas y correcciones, poemas editados, retos, preferencias, sesión, cierres diarios, asociaciones de avisos, recompensas y revisiones. Guárdalo en un lugar privado.</p>
    <button class="btn primary" id="export-data">Descargar copia JSON</button><button class="btn quiet" id="export-before">Descargar copia anterior a actualización</button></section>
    <section class="card"><div class="tile-icon">${icon('upload')}</div><h2>Importar una copia</h2><p>Revisa los registros nuevos y las diferencias antes de guardar cambios.</p>
    <label class="file-btn">Elegir archivo JSON<input id="import-data" type="file" accept=".json,application/json"></label></section></div>
    <section id="import-preview" aria-live="polite"></section>
    <section class="card backup-note"><h2>Qué conservar por separado</h2><p>Los audios viven en este navegador. Guarda los archivos originales y vuelve a importarlos en <b>Voces y alarma</b>. El JSON no contiene voces ni blobs. En otro dispositivo se vuelven a asociar los audios; la inspección y las pruebas nativas quedan pendientes.</p>
    <p>El ZIP contiene el programa. Tus datos viven en IndexedDB, asociados al navegador, su perfil y la dirección con su puerto. Borrar los datos del sitio o usar navegación privada puede hacer que los pierdas.</p></section>`;
  root.querySelector('#export-data').onclick=async()=>{try{download(await read(),ctx.day);}catch(e){ctx.flash(e.message);}};
  root.querySelector('#export-before').onclick=async()=>{try{const previous=await readBeforeMigration();if(!previous)throw Error('No hay una copia previa de migración en este dispositivo.');download(previous,ctx.day,'NEUROX-antes-actualizacion-',true);}catch(e){ctx.flash(e.message);}};
  root.querySelector('#export-before-plan').onclick=async()=>{
    try{
      const previous=await readBeforePlan();
      if(!previous)throw Error('Todavía no hay una copia previa a la aplicación del plan en este dispositivo.');
      download(previous,ctx.day,'NEUROX-antes-del-plan-');
    }catch(e){ctx.flash(e.message);}
  };
  const panel=root.querySelector('#import-preview');
  let selection=0;
  root.querySelector('#import-data').onchange=async e=>{
    const chosen=++selection;
    const file=e.target.files[0];e.target.value='';panel.replaceChildren();
    if (!file){ctx.importBusy?.(false);return;}
    ctx.importBusy?.(true);
    try {
      if (file.size>64*1024*1024) throw new Error('La copia supera el límite de lectura de 64 MiB.');
      const incoming=parseBackup(await file.text());
      const local=await read(), revision=local.revision, rows=preview(local,incoming);
      if (!panel.isConnected || selection!==chosen) return;
      const conflicts=rows.filter(r=>r.status==='conflict');
      panel.innerHTML=`<div class="card"><div class="eyebrow">Vista previa</div><h2>${esc(file.name)}</h2>
        <p>${rows.filter(r=>r.status==='new').length} nuevos · ${rows.filter(r=>r.status==='same').length} idénticos · ${conflicts.length} diferencias</p>
        ${conflicts.length?`<details><summary>Ver diferencias</summary><ul>${conflicts.map(r=>'<li>'+esc(r.label)+(r.table?' · '+esc(r.key):'')+'</li>').join('')}</ul></details>
        <label class="field">Cuando un dato existe en ambas copias<select id="conflict-rule"><option value="local">Conservar el dato de este dispositivo</option><option value="copy">Usar el dato de la copia importada</option></select></label>
        <p class="muted">Puedes descargar tu copia actual antes de continuar.</p>`:''}
        <div id="overlap-option" hidden><label><input type="checkbox" id="defer-overlap"> Conservar la exploración de este dispositivo y guardar para después la propuesta de la copia que coincida en la misma fecha.</label></div>
        <div id="merge-notes" aria-live="polite"></div>
        <div class="row"><button class="btn primary" id="apply-import">Confirmar importación</button><button class="btn" id="cancel-import">Cancelar</button></div></div>`;
      const rule=panel.querySelector('#conflict-rule'),defer=panel.querySelector('#defer-overlap');
      const button=panel.querySelector('#apply-import');
      const updatePreview=()=>{
        const plan=prepareMerge(local,incoming,rule?.value==='copy',defer.checked,rows);
        panel.querySelector('#overlap-option').hidden=!plan.overlaps;
        const issues=[...plan.errors,...plan.notes];
        panel.querySelector('#merge-notes').innerHTML=issues.length ? '<h3>Al combinar los datos</h3><ul>'+
          issues.map(issue=>'<li>'+esc(issue)+'</li>').join('')+'</ul>' : '';
        button.disabled=plan.errors.length>0;
      };
      if (rule) rule.onchange=updatePreview;
      defer.onchange=updatePreview;
      updatePreview();
      panel.querySelector('#cancel-import').onclick=()=>{selection++;panel.replaceChildren();};
      panel.querySelector('#apply-import').onclick=async e=>{
        const btn=e.currentTarget;btn.disabled=true;
        try {
          const preferCopy=rule?.value==='copy',deferUsed=defer.checked;
          await ctx.save(d=>{
            if(d.revision!==revision) throw new Error('Hay cambios desde la vista previa. Selecciona la copia otra vez para revisarlos.');
            mergeBackup(d,incoming,preferCopy,deferUsed);
          });
          await ctx.refresh();ctx.flash('Importación guardada.');
        }catch(err){btn.disabled=false;ctx.flash(err.message);}
      };
    } catch(err) {if (selection===chosen) panel.textContent='No se importó el archivo. '+err.message;}
    finally{if(selection===chosen)ctx.importBusy?.(false);}
  };
}
