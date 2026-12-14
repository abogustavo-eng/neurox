import {guideFor} from './plan.js';
import {language} from './plantilla.js';
import {esc} from './shared.js';

const number = value => new Intl.NumberFormat(language,{maximumFractionDigits:2}).format(value);
const dayText = day => day.split('-').reverse().join('/');
export function warmupResource(settings) {
  const info=guideFor(settings).warmup;
  if (!info) return '';
  const video='https://www.youtube.com/watch?v='+encodeURIComponent(info.videoId);
  const start=Math.floor(info.offset/60)+':'+String(info.offset%60).padStart(2,'0');
  return `<section class="card warmup-resource"><h2>Calentamiento — ${esc(info.author)}</h2>
    <p>${esc(info.title)}</p>
    <div class="row"><a class="btn" href="${video}" target="_blank" rel="noopener noreferrer">Abrir calentamiento</a>
    <a href="${video}&amp;t=${info.offset}s" target="_blank" rel="noopener noreferrer">Desde ${start}</a></div>
    <p class="field-hint">YouTube requiere conexión. Tiempo previsto en tu plan: ${esc(settings.warmupMinutes)} min. Al volver, registra lo que practicaste. Si hay malestar, puedes descansar.</p></section>`;
}

function numField(label,name,value,{max=1440,min=0,step='any',required=false}={}) {
  return `<label class="field"><span>${esc(label)}</span><input type="number" name="${name}" min="${min}" max="${max}" step="${step}" value="${esc(value ?? '')}" ${required?'required':''}></label>`;
}
function textField(label,name,value,required=false,max=600) {
  return `<label class="field"><span>${esc(label)}</span><textarea name="${name}" rows="2" maxlength="${max}" ${required?'required':''}>${esc(value ?? '')}</textarea></label>`;
}
function textInput(label,name,value,required=false) {
  return `<label class="field"><span>${esc(label)}</span><input name="${name}" value="${esc(value ?? '')}" maxlength="200" ${required?'required':''}></label>`;
}
export function confirmFields(activity,minutes,settings,record={}) {
  const duration=numField('Minutos que practiqué','minutes',minutes,{required:true});
  let fields;
  switch (activity.kind) {
    case 'reading':
      fields=textInput('Libro o texto','book',record.book,true)+'<div class="grid2">'+
        numField('Página inicial','pageStart',record.pageStart,{min:1,max:1000000,step:1})+
        numField('Página final','pageEnd',record.pageEnd,{min:1,max:1000000,step:1})+'</div>'+
        '<p class="field-hint">Cada cara numerada cuenta como una página. Si leíste parte de una página, deja el intervalo vacío.</p>'+duration+
        textField('Una idea que recuerdo','idea1',record.idea1,true)+textField('Segunda idea, si la recuerdo','idea2',record.idea2);
      break;
    case 'english':
      fields='<p class="field-hint">Puedes combinar escuchar, repetir, hablar sin leer y repasar.</p>'+duration+'<div class="grid2">'+
        numField('Minutos de escucha','listenMinutes',record.listenMinutes ?? 0,{required:true})+
        numField('Minutos de habla','speakMinutes',record.speakMinutes ?? 0,{required:true})+'</div>'+textField('Frases o material que practiqué','note',record.note,true);
      break;
    case 'movement':
      fields=textInput('Otra práctica que elegí, si corresponde','practice',record.practice)+duration+
        '<label><input type="checkbox" name="warmupDone" '+(record.warmupDone?'checked':'')+'> Hice el calentamiento'+(guideFor(settings).warmup?' de '+esc(guideFor(settings).warmup.author):'')+'</label>'+
        numField('Minutos de calentamiento incluidos en el total','warmupMinutes',record.warmupDone?record.warmupMinutes:settings.warmupMinutes)+
        numField('Sentadillas adicionales que hice (repeticiones, si corresponde)','squatReps',record.squatReps,{step:1,max:100000})+
        textField('Molestias, si las hubo','discomfort',record.discomfort);
      break;
    default:
      fields=duration+textField('Qué practiqué','note',record.note,true);
  }
  return '<div class="form-stack">'+fields+'</div>';
}
const val=(f,k)=>String(f.get(k) ?? '').trim();
export function readConfirmation(activity,f) {
  const v={};
  for(const k of ['book','note','idea1','idea2','practice','discomfort']) v[k]=val(f,k);
  for(const k of ['minutes','listenMinutes','speakMinutes']) v[k]=Number(val(f,k));
  v.pageStart=val(f,'pageStart')?Number(f.get('pageStart')):null;
  v.pageEnd=val(f,'pageEnd')?Number(f.get('pageEnd')):null;
  if ((v.pageStart===null)!==(v.pageEnd===null) || (v.pageStart!==null && v.pageEnd<v.pageStart))
    throw new Error('Indica las dos páginas en orden, o deja ambas vacías.');
  v.pages=v.pageStart===null?0:v.pageEnd-v.pageStart+1;
  if(v.listenMinutes>v.minutes || v.speakMinutes>v.minutes)
    throw new Error('Los minutos de escucha y de habla no pueden superar individualmente el total practicado.');
  if(activity.kind==='movement') {
    v.warmupDone=f.has('warmupDone');
    v.warmupMinutes=v.warmupDone?Number(val(f,'warmupMinutes')):0;
    v.squatReps=val(f,'squatReps')?Number(f.get('squatReps')):null;
    if(v.warmupDone && (v.warmupMinutes<=0 || v.warmupMinutes>v.minutes))
      throw new Error('Indica los minutos de calentamiento dentro del total practicado.');
  }
  const evidence={reading:v.book && v.idea1,english:v.note,movement:v.practice || v.warmupDone || v.squatReps>0,general:v.note};
  if(!evidence[activity.kind]) throw new Error('Escribe brevemente lo que practicaste.');
  return v;
}
export function validMovement(r) {
  if(r.warmupDone===undefined && r.warmupMinutes===undefined && r.squatReps===undefined) return true;
  return r.kind==='movement' && typeof r.warmupDone==='boolean' && Number.isFinite(r.warmupMinutes) &&
    (r.warmupDone ? r.warmupMinutes>0 && r.warmupMinutes<=r.minutes : r.warmupMinutes===0) &&
    (r.squatReps===null || (Number.isInteger(r.squatReps) && r.squatReps>=0 && r.squatReps<=100000));
}
function details(record,labels) {
  const spoken=record.kind==='english' || record.poetry?.state==='done';
  const rows=[
    ['Resultado', labels[record.status]], ['Tiempo registrado',number(record.minutes)+' min'],
    ['Libro o texto',record.book],['Páginas',record.pageStart!=null ? record.pageStart+' – '+record.pageEnd+' ('+record.pages+')' : ''],
    ['Primera idea',record.idea1],['Segunda idea',record.idea2],
    ['Escucha',spoken && record.listenMinutes?number(record.listenMinutes)+' min':''],
    ['Habla en inglés',spoken?number(record.speakMinutes)+' min':''],['Práctica',record.practice],
    ['Calentamiento',record.warmupDone?number(record.warmupMinutes)+' min':''],
    ['Sentadillas adicionales',record.squatReps!=null?String(record.squatReps):''],
    ['Molestias',record.discomfort],['Poema',record.poetry?.state==='done'?record.poetry.poem.title:''],
    ['Comprensión',record.poetry?.state==='done'?record.poetry.understanding:''],
    ['Versión del poema',record.poetry?.state==='done'?(record.poetry.oneLine?'Una línea':'Lectura del poema'):''],
    ['Qué hice',record.poetry?.state==='done' && record.note===record.poetry.understanding?'':record.note],
    ['Tipo de regreso',record.status==='returned' && typeof record.practicedOnReturn==='boolean'?(record.practicedOnReturn?'Práctica realizada':'Preparación'):''],
    ['Motivo',record.reason],['Vueltas al foco',record.returns?String(record.returns):''],['Lo miro después',record.later]
  ];
  return '<dl class="pd-list">'+rows.filter(([,v])=>v).map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl>';
}
function editMode(status,r) {
  if (status==='returned') return r.poetry?.state==='done'?'poem':'return';
  return status==='minimum'||status==='full'?'practice':'rest';
}
function editorFields(mode,r,settings) {
  if(mode==='practice') return confirmFields(r,r.minutes,settings,r);
  if(mode==='poem') return numField('Minutos reales que leí en voz alta','minutes',r.minutes,{required:true,min:0.001})+
    textField('Qué comprendí','understanding',r.poetry.understanding,true)+
    '<label><input type="checkbox" name="oneLine" '+(r.poetry.oneLine?'checked':'')+'> Hice la versión de una línea</label>';
  if(mode==='return') return '<label><input type="checkbox" name="practicedOnReturn" '+(r.practicedOnReturn===true?'checked':'')+'> Hice una práctica de regreso</label>'+
    numField('Minutos practicados','minutes',r.practicedOnReturn===false?0:r.minutes,{required:true})+textField('Qué hice al retomar','note',r.note,true,1200);
  return textField('Motivo o detalle','reason',r.reason);
}
function proposed(r,f) {
  const result={...r,status:val(f,'status')};
  const mode=editMode(result.status,r);
  delete result.practicedOnReturn;
  if (result.poetry && result.poetry.state!=='closed' && mode!=='poem' && !(result.status==='missed' && result.poetry.state==='open')) {
    result.poetry={...result.poetry,state:'closed'};
  }
  if(mode==='practice') Object.assign(result,readConfirmation(r,f));
  else {
    Object.assign(result,{minutes:0,pages:0,pageStart:null,pageEnd:null,book:'',idea1:'',idea2:'',note:'',listenMinutes:0,speakMinutes:0,practice:'',discomfort:''});
    delete result.warmupDone;delete result.warmupMinutes;delete result.squatReps;
    if(mode==='poem') {
      const understanding=val(f,'understanding');
      if(!understanding) throw new Error('Escribe lo que comprendiste del poema.');
      result.poetry={...r.poetry,understanding,oneLine:f.has('oneLine')};
      result.minutes=Number(val(f,'minutes'));result.speakMinutes=result.minutes;
      result.practicedOnReturn=true;result.note=understanding;
    } else if(mode==='return') {
      result.practicedOnReturn=f.has('practicedOnReturn');result.note=val(f,'note');
      result.minutes=result.practicedOnReturn?Number(val(f,'minutes')):0;
      if(!result.note) throw new Error('Describe el paso que realizaste al retomar.');
    } else result.reason=val(f,'reason');
  }
  result.later=val(f,'later');
  return result;
}
function dateTime(at,zone) {
  return new Intl.DateTimeFormat(language,{timeZone:zone,dateStyle:'short',timeStyle:'short',hour12:false}).format(new Date(at));
}

export function openRecord(ctx,record,labels,openDialog,validRecord) {
  const prior=record.edits || [];
  const audit=prior.length?'<details><summary>Correcciones guardadas ('+prior.length+')</summary>'+prior.slice().reverse().map(e=>
    '<details><summary>Antes del cambio · '+esc(dateTime(e.at,ctx.data.settings.zone))+'</summary>'+details(e.before,labels)+'</details>').join('')+'</details>':'';
  const dialog=openDialog(ctx,record.name,'<p class="pd-sub">'+esc(dayText(record.day))+'</p><div data-record-detail>'+
    details(record,labels)+audit+'<button class="btn" data-edit-record>Corregir o ampliar registro</button></div>');
  const detail=dialog.querySelector('[data-record-detail]');
  dialog.querySelector('[data-edit-record]').onclick=()=> {
    const statuses=record.poetry?.state==='done'?['returned','rest','missed']:Object.keys(labels);
    const options=statuses.map(k=>'<option value="'+k+'" '+(record.status===k?'selected':'')+'>'+labels[k]+'</option>').join('');
    detail.innerHTML='<form class="form-stack" data-edit-form><p>Introduce los totales finales de esta práctica. Elige el resultado que alcanzaste.</p>'+
      '<label class="field">Resultado<select name="status">'+options+'</select></label><div class="form-stack" data-edit-fields></div>'+
      textField('Lo miro después','later',record.later)+'<button type="submit" class="btn primary">Revisar cambio</button></form>'+
      '<div data-edit-preview hidden></div><p role="alert" data-edit-error></p>';
    const form=detail.querySelector('form'),state=form.elements.status,fields=form.querySelector('[data-edit-fields]');
    const preview=detail.querySelector('[data-edit-preview]'),error=detail.querySelector('[data-edit-error]');
    let currentMode;
    function selectFields() {
      const mode=editMode(state.value,record);
      if(mode===currentMode) return;
      currentMode=mode;
      fields.innerHTML=editorFields(mode,record,ctx.data.settings);
      if(mode==='return') {
        const sync=()=>{form.elements.minutes.disabled=!form.elements.practicedOnReturn.checked;};
        form.elements.practicedOnReturn.oninput=sync;sync();
      }
    }
    state.onchange=selectFields;selectFields();
    form.onsubmit=e=>{
      e.preventDefault();error.textContent='';
      try {
        const next=proposed(record,new FormData(form));
        if(!validRecord(next)) throw new Error('Revisa los datos de la práctica antes de guardar.');
        const original=JSON.stringify(record);
        if(JSON.stringify(next)===original) throw new Error('El registro ya contiene estos datos.');
        preview.innerHTML='<h3>Antes</h3>'+details(record,labels)+'<h3>Después</h3>'+details(next,labels)+
          '<div class="row"><button class="btn primary" data-commit-edit>Confirmar corrección</button><button class="btn quiet" data-back-edit>Seguir editando</button></div>';
        form.hidden=true;preview.hidden=false;
        preview.querySelector('[data-back-edit]').onclick=()=>{preview.hidden=true;form.hidden=false;};
        preview.querySelector('[data-commit-edit]').onclick=async ev=>{
          const button=ev.currentTarget;button.disabled=true;
          try {
            await ctx.save(data=>{
              if(data.session?.day===record.day && data.session.habitId===record.habitId) throw new Error('Esta misma práctica está abierta. Puedes corregir las demás.');
              const key=record.day+'|'+record.habitId,live=data.records[key];
              if(JSON.stringify(live)!==original) throw new Error('Este registro cambió en otra pestaña. Cierra el detalle y revisa los datos actuales.');
              const {edits=[],...before}=live;
              const at=Math.max(Date.now(),live.updatedAt+1);
              data.records[key]={...next,updatedAt:at,edits:[...edits,{at,before}]};
            });
            dialog.close();await ctx.refresh();ctx.flash('Corrección guardada en el mismo registro.');
          } catch(err) {error.textContent=err.message;button.disabled=false;}
        };
      } catch(err) {error.textContent=err.message;}
    };
  };
}
