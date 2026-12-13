import {esc,icon,VERSION} from './shared.js';
import {validateSettings,addNewSettings,guideFor} from './plan.js';
import {validatePracticeData,supportsSavedReward} from './practice.js';
import {read} from './store.js';

const oldSettings=new WeakMap();
const collections={records:'Prácticas',rewards:'Recompensas',reviews:'Revisiones'};
const sections={settings:'Plan y preferencias',alarmDays:'Días de alarma',session:'Sesión en curso'};
const plain=v=>v!==null && typeof v==='object' && !Array.isArray(v);
const own=(obj,k)=>Object.prototype.hasOwnProperty.call(obj,k);
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (plain(value)) return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));
  return value;
}
const equal=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
function payload(d) {
  return {settings:{...d.settings,guide:guideFor(d.settings)},session:d.session,alarmDays:d.alarm.days,records:d.records,rewards:d.rewards,reviews:d.reviews};
}
export function exportData(data) {
  return {format:'NEUROX',schema:2,version:VERSION,exportedAt:new Date().toISOString(),data:payload(data)};
}
export function parseBackup(text) {
  const obj=JSON.parse(text,(k,v)=>{
    if (['__proto__','constructor','prototype'].includes(k)) throw new Error('La copia contiene una clave incompatible.');
    return v;
  });
  if (!plain(obj) || obj.format!=='NEUROX' || ![1,2].includes(obj.schema) || !plain(obj.data))
    throw new Error('Esta versión admite copias JSON de NEUROX con esquema 1 o 2.');
  const d=obj.data;
  if (obj.schema===1 && plain(d.settings)) {
    oldSettings.set(d,d.settings);
    d.settings=addNewSettings(d.settings);
  }
  const keys=[...Object.keys(sections),...Object.keys(collections)];
  if (Object.keys(d).length!==keys.length || !keys.every(k=>own(d,k)) || !validateSettings(d.settings)
       || !Array.isArray(d.alarmDays) || new Set(d.alarmDays).size!==d.alarmDays.length
       || !d.alarmDays.every(n=>Number.isInteger(n)&&n>=0&&n<=6)
       || !Object.keys(collections).every(k=>plain(d[k])) || !validatePracticeData(d))
    throw new Error('Los campos, fechas o registros no corresponden al esquema esperado. Se conservan tus datos.');
  return d;
}
function settingsToImport(incoming,local) {
  const prefs=oldSettings.has(incoming) ? addNewSettings(oldSettings.get(incoming),local.settings) : incoming.settings;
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
  return rows;
}
function practiceName(records,key) {
  const r=records[key];
  return r ? '«'+r.name+'» del '+r.day.split('-').reverse().join('/') : key;
}
function prepareMerge(data,incoming,preferCopy,deferUsed,rows) {
  // Existing and imported records stay immutable while both options are previewed.
  const local=payload(data);
  const result={...local,records:{...local.records},rewards:{...local.rewards},reviews:{...local.reviews}};
  const notes=[],errors=[];
  for (const row of rows) {
    if (row.status==='same' || (row.status==='conflict' && !preferCopy)) continue;
    if (row.table) result[row.table][row.key]=incoming[row.table][row.key];
    else result[row.key]=row.key==='settings'?settingsToImport(incoming,local):incoming[row.key];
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
  if (!errors.length && (!validateSettings(result.settings) || !validatePracticeData(result)))
    errors.push('La combinación seleccionada contiene registros incompatibles. Conserva ambas copias y revisa los resultados en sus dispositivos de origen.');
  return {result,notes,errors,overlaps};
}
export function mergeBackup(data,incoming,preferCopy=false,deferUsed=false) {
  const {result,errors}=prepareMerge(data,incoming,preferCopy,deferUsed,preview(data,incoming));
  if (errors.length) throw new Error(errors.join(' '));
  for (const key of [...Object.keys(collections),'settings','session']) data[key]=result[key];
  data.alarm.days=result.alarmDays;
}
function download(data,day) {
  const content=JSON.stringify(exportData(data),null,2);
  const url=URL.createObjectURL(new Blob([content],{type:'application/json'}));
  const a=document.createElement('a');
  a.href=url;a.download='NEUROX-respaldo-'+day+'.json';
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export function renderBackup(ctx) {
  const root=ctx.root;
  root.innerHTML=`<header class="page-head"><div class="eyebrow">Biblioteca personal</div><h1>Copias de seguridad</h1><p>Traslada tu plan y tus registros entre navegadores y dispositivos.</p></header>
    <div class="grid2"><section class="card"><div class="tile-icon">${icon('download')}</div><h2>Exportar mis datos</h2>
    <p>El archivo JSON incluye prácticas y correcciones, poemas editados, retos, preferencias, sesión, recompensas y revisiones. Guárdalo en un lugar privado.</p>
    <button class="btn primary" id="export-data">Descargar copia JSON</button></section>
    <section class="card"><div class="tile-icon">${icon('upload')}</div><h2>Importar una copia</h2><p>Revisa los registros nuevos y las diferencias antes de guardar cambios.</p>
    <label class="file-btn">Elegir archivo JSON<input id="import-data" type="file" accept=".json,application/json"></label></section></div>
    <section id="import-preview" aria-live="polite"></section>
    <section class="card backup-note"><h2>Qué conservar por separado</h2><p>Los audios viven en este navegador. Guarda los archivos originales y vuelve a importarlos en <b>Voces y alarma</b>. En otro dispositivo, la prueba de Reloj empieza pendiente.</p>
    <p>El ZIP contiene el programa. Tus datos viven en IndexedDB, asociados al navegador, su perfil y la dirección con su puerto. Borrar los datos del sitio o usar navegación privada puede hacer que los pierdas.</p></section>`;
  root.querySelector('#export-data').onclick=async()=>{try{download(await read(),ctx.day);}catch(e){ctx.flash(e.message);}};
  const panel=root.querySelector('#import-preview');
  let selection=0;
  root.querySelector('#import-data').onchange=async e=>{
    const chosen=++selection;
    const file=e.target.files[0];e.target.value='';panel.replaceChildren();
    if (!file) return;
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
  };
}
