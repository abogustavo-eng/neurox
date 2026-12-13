import {esc,todayKey} from './shared.js';

const labels=['Reto de poesía','Reto de regreso','Penalización constructiva'];
const originals=[
  ['kitchen','The Kitchen Window',[
    'I wash a pear beneath the tap.',
    'A drop runs slowly down my wrist.',
    'Outside, my sister waves at me.',
    'I lift the pear and wave it back.'
  ],'Lavo una pera en el grifo. Una gota me baja por la muñeca. Mi hermana me saluda desde fuera y le devuelvo el saludo con la pera.',
  'tap','Grifo del que sale el agua.','wrist','Muñeca, donde la mano se une al brazo.'],
  ['platform','Two Seats',[
    'My bag sits on the seat beside me.',
    'A woman boards the crowded train.',
    'I move my bag onto my knees.',
    'She sits and folds her bright red scarf.'
  ],'Mi bolsa ocupa el asiento de al lado. Sube una mujer al tren lleno. Pongo la bolsa en mis rodillas para que se siente y ella dobla su bufanda.',
  'boards','Sube a un tren, un autobús u otro transporte.','scarf','Bufanda que se lleva alrededor del cuello.'],
  ['keys','A Spare Key',[
    'My neighbor gives me one small key.',
    '“My plants get thirsty when I leave.”',
    'On Friday I unlock her door.',
    'One green leaf brushes my sleeve.'
  ],'Mi vecina me deja una llave para regar sus plantas cuando se vaya. El viernes abro la puerta y una hoja verde me roza la manga.',
  'thirsty','Sediento, con necesidad de agua.','sleeve','Manga, la parte de la ropa que cubre el brazo.'],
  ['shop','The Last Loaf',[
    'One loaf is left upon the shelf.',
    'The baker cuts it clean in two.',
    'I take one half across the street.',
    'My brother brings the soup for two.'
  ],'Solo queda un pan en el estante. El panadero lo corta por la mitad. Cruzo la calle con mi mitad y mi hermano trae sopa para los dos.',
  'loaf','Pieza entera de pan.','shelf','Estante donde se colocan cosas.'],
  ['rain','After the Rain',[
    'A puddle holds a piece of sky.',
    'My little cousin stops to look.',
    'A passing bus rolls through the blue.',
    'We watch the sky come back again.'
  ],'Un charco refleja el cielo. Mi prima pequeña se detiene a mirarlo. Un autobús cruza el reflejo azul y esperamos hasta verlo aparecer otra vez.',
  'puddle','Charco, agua acumulada en el suelo.','rolls','Rueda o avanza sobre ruedas.'],
  ['thread','The Blue Button',[
    'A button drops beside my shoe.',
    'I find some thread inside a tin.',
    'My father holds the fabric still.',
    'I stitch the button on again.'
  ],'Se me cae un botón al lado del zapato. Encuentro hilo en una lata. Mi padre sujeta la tela y vuelvo a coser el botón.',
  'thread','Hilo que se usa para coser.','stitch','Coser, uniendo la tela con puntadas.'],
  ['stairs','Three Floors',[
    'The lift is quiet, so we climb.',
    'You carry milk. I carry bread.',
    'We stop to set the bottles down.',
    'Then up one final flight of stairs.'
  ],'Como el ascensor está parado, subimos por las escaleras. Tú llevas leche y yo llevo pan. Paramos para apoyar las botellas y subimos el último tramo.',
  'lift','Ascensor, también llamado elevator.','flight','En flight of stairs significa tramo de escaleras.'],
  ['lamps','Closing Time',[
    'The shopkeeper turns out the light.',
    'He checks the lock and takes my hand.',
    'We walk home past the window glass.',
    'Our shadows stretch across the street.'
  ],'El tendero apaga la luz, comprueba la cerradura y me toma de la mano. De camino a casa pasamos junto al escaparate y nuestras sombras se alargan por la calle.',
  'lock','Cerradura que mantiene la puerta cerrada.','stretch','Estirarse o alargarse.']
].map(([id,title,lines,translation,t1,m1,t2,m2])=>({
  id,title,lines,translation,words:[{term:t1,meaning:m1},{term:t2,meaning:m2}],audioHash:null
}));

export function poemReadingHTML(poem) {
  return '<h3 lang="en">'+esc(poem.title)+'</h3><p lang="en">'+poem.lines.map(esc).join('<br>')+'</p><p>'+esc(poem.translation)+'</p><dl class="pd-list">'+poem.words.map(w=>'<div><dt lang="en">'+esc(w.term)+'</dt><dd>'+esc(w.meaning)+'</dd></div>').join('')+'</dl>';
}

export function defaultPoetry() {
  return {label:labels[0],minutes:3,poems:structuredClone(originals)};
}
const obj=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const string=(x,max)=>typeof x==='string' && x.trim().length>0 && x.length<=max;
const minutes=x=>Number.isInteger(x) && x>=2 && x<=5;
function date(x) {
  if(typeof x!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const d=new Date(x+'T12:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10)===x;
}
function validPoem(p) {
  return obj(p) && originals.some(o=>o.id===p.id) && string(p.title,120) &&
    Array.isArray(p.lines) && p.lines.length>=4 && p.lines.length<=8 &&
    p.lines.every(line=>string(line,180) && !/[\r\n]/.test(line)) && string(p.translation,1200) &&
    Array.isArray(p.words) && p.words.length===2 && p.words.every(w=>obj(w) && string(w.term,60) && string(w.meaning,240)) &&
    (p.audioHash===null || typeof p.audioHash==='string' && /^[a-f0-9]{64}$/.test(p.audioHash));
}
export function validPoetrySettings(config) {
  return obj(config) && labels.includes(config.label) && minutes(config.minutes) &&
    Array.isArray(config.poems) && config.poems.length===originals.length &&
    config.poems.every(validPoem) && new Set(config.poems.map(p=>p.id)).size===originals.length;
}
export function validPoetryRecord(r) {
  if (!Object.hasOwn(r,'poetry')) return true;
  const p=r.poetry;
  if (!obj(p) || !validPoem(p.poem) || !minutes(p.targetMinutes) || !Number.isSafeInteger(p.selectedAt) || p.selectedAt<0 ||
      !date(p.startDay) || !(p.completedDay===null || date(p.completedDay)) ||
      typeof p.understanding!=='string' || p.understanding.length>600 || typeof p.oneLine!=='boolean') return false;
  if (p.state==='open') return r.status==='missed' && p.completedDay===null && !p.understanding && r.minutes===0 && r.pages===0;
  if (p.state==='done') return r.status==='returned' && r.practicedOnReturn===true &&
    p.completedDay!==null && string(p.understanding,600) && r.minutes>0 && r.minutes===r.speakMinutes &&
    r.pages===0 && r.pageStart===null && r.pageEnd===null && r.listenMinutes===0 &&
    !r.warmupDone && !r.warmupMinutes && !r.squatReps;
  return p.state==='closed';
}
function occupiedDays(record) {
  const poems=[record.poetry,...(record.edits||[]).map(e=>e.before?.poetry)].filter(Boolean);
  return new Set(poems.flatMap(p=>[p.startDay,p.completedDay]).filter(Boolean));
}
export function validPoetryDays(records) {
  const used=new Set();
  let open=0;
  for (const r of Object.values(records)) {
    if(r.poetry?.state==='open' && ++open>1) return false;
    for(const day of occupiedDays(r)) {
      if(used.has(day)) return false;
      used.add(day);
    }
  }
  return true;
}
export function availablePoetry(data,day) {
  return !Object.values(data.records).some(r=>r.poetry?.state==='open' || occupiedDays(r).has(day));
}
function nextPoem(data,previous) {
  const candidates=data.settings.poetry.poems.filter(p=>p.id!==previous?.poem.id);
  return structuredClone(candidates[Math.floor(Math.random()*candidates.length)]);
}
export function beginPoetry(data,record) {
  const day=todayKey(data.settings.zone);
  if (data.session || record.status!=='missed' || record.poetry || !availablePoetry(data,day))
    throw new Error('Hoy puedes elegir un paso mínimo, reprogramar o descansar. Solo hay un reto de poesía por día.');
  if(record.minutes || record.pages || record.warmupDone || record.squatReps)
    throw new Error('Este registro ya contiene práctica. Revisa sus datos antes de empezar un reto.');
  const previous=Object.values(data.records).map(r=>r.poetry).filter(Boolean).sort((a,b)=>b.selectedAt-a.selectedAt)[0];
  record.poetry={state:'open',startDay:day,completedDay:null,poem:nextPoem(data,previous),
    selectedAt:Math.max(Date.now(),(previous?.selectedAt||0)+1),targetMinutes:data.settings.poetry.minutes,understanding:'',oneLine:false};
  record.updatedAt=Date.now();
}
function attribution(p) {
  const o=originals.find(x=>x.id===p.id);
  return p.title===o.title && p.translation===o.translation && JSON.stringify(p.lines)===JSON.stringify(o.lines) &&
    o.words.every((v,i)=>v.term===p.words[i].term && v.meaning===p.words[i].meaning) ? 'Original de NEUROX' : 'Edición personal';
}
function option(value,text,current) {
  return '<option value="'+esc(value)+'"'+(value===current?' selected':'')+'>'+esc(text)+'</option>';
}
function field(label,name,value,max,multiline=false) {
  const input=multiline?'<textarea name="'+name+'" rows="4" required maxlength="'+max+'">'+esc(value)+'</textarea>':
    '<input name="'+name+'" value="'+esc(value)+'" maxlength="'+max+'" required>';
  return '<label class="field"><span>'+esc(label)+'</span>'+input+'</label>';
}
function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
function ensureSame(current,initial) {
  if(!same(current,initial)) throw new Error('Otra pestaña cambió estos datos. Conserva tu texto y vuelve a abrir el formulario para revisar la versión guardada.');
}
export function renderPoetrySettings(ctx,container) {
  if (!container) return;
  const config=structuredClone(ctx.data.settings.poetry);
  const voices=Object.values(ctx.data.voices);
  const editor=p=>{
    const missing=p.audioHash && !voices.some(v=>v.hash===p.audioHash);
    const sounds=option('','Practicar sin audio',p.audioHash??'')+voices.map(v=>option(v.hash,v.name,p.audioHash)).join('')+
      (missing?option(p.audioHash,'Audio asociado pendiente de reimportar',p.audioHash):'');
    return '<details class="plan-add"><summary>'+esc(p.title)+'</summary><form data-poem="'+esc(p.id)+'" class="form-stack">'+
      '<small>'+attribution(p)+'</small>'+field('Título','title',p.title,120)+
      field('Poema en inglés · 4–8 versos, uno por línea','lines',p.lines.join('\n'),1500,true)+
      field('Traducción breve','translation',p.translation,1200,true)+
      p.words.map((w,i)=>'<div class="grid2">'+field('Palabra '+(i+1),'term'+i,w.term,60)+field('Significado','meaning'+i,w.meaning,240)+'</div>').join('')+
      '<label class="field"><span>Grabación asociada</span><select name="audioHash">'+sounds+'</select></label>'+
      '<button type="submit" class="btn primary">Guardar poema</button></form></details>';
  };
  container.innerHTML='<section class="card plan-section"><h2>Poesía en inglés</h2><form data-poetry-config class="form-stack">'+
    '<div class="grid2"><label class="field">Nombre del reto<select name="label">'+labels.map(v=>option(v,v,config.label)).join('')+'</select></label>'+
    '<label class="field">Minutos propuestos<input type="number" name="minutes" min="2" max="5" step="1" required value="'+config.minutes+'"></label></div>'+
    '<button class="btn primary" type="submit">Guardar preferencias de poesía</button></form>'+
    '<p>Abre un poema para editarlo o asociar una grabación importada en Voces y alarma.</p>'+config.poems.map(editor).join('')+'</section>';
  for (const form of container.querySelectorAll('form')) form.onsubmit=async event=>{
    event.preventDefault();
    if(!form.reportValidity() || form.dataset.busy) return;
    const val=new FormData(form), id=form.dataset.poem, text=k=>String(val.get(k)||'').trim();
    form.dataset.busy='1';
    try {
      await ctx.save(d=>{
        const live=d.settings.poetry;
        if(id) {
          const i=live.poems.findIndex(p=>p.id===id), initial=config.poems.find(p=>p.id===id);
          ensureSame(live.poems[i],initial);
          const poem={id,title:text('title'),lines:text('lines').split(/\r?\n/).map(l=>l.trim()),translation:text('translation'),
            words:[0,1].map(j=>({term:text('term'+j),meaning:text('meaning'+j)})),audioHash:text('audioHash')||null};
          if(!validPoem(poem)) throw new Error('Comprueba los 4–8 versos sin líneas vacías (hasta 180 caracteres por verso), la traducción y las dos palabras.');
          if(poem.audioHash && poem.audioHash!==initial.audioHash && !Object.values(d.voices).some(v=>v.hash===poem.audioHash))
            throw new Error('La voz seleccionada cambió en otra pestaña. Vuelve a abrir los ajustes de poesía.');
          live.poems[i]=poem;
        } else {
          ensureSame([live.label,live.minutes],[config.label,config.minutes]);
          const n=Number(text('minutes')),label=text('label');
          if(!minutes(n) || !labels.includes(label)) throw new Error('Elige una etiqueta del menú y entre 2 y 5 minutos.');
          live.minutes=n;live.label=label;
        }
      });
      await ctx.refresh();ctx.flash(id?'Poema guardado.':'Preferencias de poesía guardadas.');
    } catch(err){ctx.flash(err.message);} finally{delete form.dataset.busy;}
  };
}

// Each save compares the displayed record with the current IndexedDB record.
// A poem is copied into the challenge so later edits to the library do not rewrite past practice.
export function renderChallenge(ctx,initial,dialog) {
  let snapshot=structuredClone(initial), queue=Promise.resolve(), audioTools;
  const key=initial.day+'|'+initial.habitId;
  const box=document.createElement('div');dialog.append(box);
  function bind(element,event,fn) {
    element.addEventListener(event,e=>{
      if (event==='submit') e.preventDefault();
      queue=queue.then(async()=>{if(dialog.isConnected) await fn(e);}).catch(err=>{
        const msg=box.querySelector('[role=alert]');
        if(msg) msg.textContent=err.message;
        else ctx.flash(err.message);
      });
    });
  }
  async function change(mutate) {
    await ctx.save(data=>{
      if(data.session) throw new Error('Hay una sesión abierta. Vuelve a Hoy para continuar.');
      const record=data.records[key];
      ensureSame(record,snapshot);
      if(record.poetry.state!=='open') throw new Error('El reto ya se cerró.');
      mutate(record,data);
      record.updatedAt=Math.max(Date.now(),record.updatedAt+1);
      if(!validPoetryRecord(record) || !validPoetryDays(data.records))
        throw new Error('Ya hay otro reto de poesía en esta fecha. Puedes dejar este reto sin completar.');
    });
    snapshot=structuredClone(ctx.data.records[key]);
  }
  function draw() {
    const p=snapshot.poetry,poem=p.poem;
    const libraryPoem=ctx.data.settings.poetry.poems.find(item=>item.id===poem.id);
    const audioHash=libraryPoem && same(libraryPoem.lines,poem.lines) ? libraryPoem.audioHash : poem.audioHash;
    const voice=Object.values(ctx.data.voices).find(v=>v.hash===audioHash);
    box.innerHTML='<p class="pd-sub">'+esc(snapshot.name)+' · '+esc(attribution(poem))+'</p>'+
      poemReadingHTML(poem)+
      '<div class="row"><button type="button" class="btn quiet" data-other-poem>Elegir otro poema</button>'+
      (voice?'<button type="button" class="btn quiet" data-poem-audio>Escuchar mi audio</button>':'')+'</div>'+
      (voice?'<div data-player></div>':'<p class="field-hint">Puedes practicar sin audio. Asocia una grabación a este poema en Mi plan → Preferencias.</p>')+
      '<ol><li>Lee el significado y las dos palabras.</li><li>Lee en voz alta despacio. En la versión mínima, elige una sola línea.</li>'+
      '<li>Repite una vez.</li><li>Di una frase tuya con una de las palabras.</li></ol>'+
      '<form class="form-stack"><label class="field">Duración propuesta (min)<select name="target">'+[2,3,4,5].map(n=>option(n,String(n),p.targetMinutes)).join('')+'</select></label>'+
      '<p class="field-hint">Puedes terminar antes. Puedes mirar el poema durante toda la práctica.</p>'+
      '<label><input type="checkbox" name="oneLine"'+(p.oneLine?' checked':'')+'> Hice la versión de una línea</label>'+
      '<label class="field">Minutos reales de práctica oral<input type="number" name="actual" min="0.01" max="1440" step="any" placeholder="Ej. 1,5" required></label>'+
      '<label class="field">En mis palabras, ¿qué entendí?<textarea name="understanding" maxlength="600" rows="2" required></textarea></label>'+
      '<button type="submit" class="btn primary">Reto cumplido</button></form>'+
      '<button type="button" class="btn quiet" data-release>Dejar el reto sin completar</button><p role="alert"></p>';
    const form=box.querySelector('form');
    bind(form.elements.target,'change',()=>change(r=>{r.poetry.targetMinutes=Number(form.elements.target.value);}));
    bind(form.elements.oneLine,'change',()=>change(r=>{r.poetry.oneLine=form.elements.oneLine.checked;}));
    bind(box.querySelector('[data-other-poem]'),'click',async()=>{
      if((form.elements.understanding.value || form.elements.actual.value) && !confirm('¿Elegir otro poema y empezar una nueva nota de comprensión?')) return;
      await change((r,data)=>{
        r.poetry.poem=nextPoem(data,r.poetry);
        r.poetry.selectedAt=Math.max(Date.now(),r.poetry.selectedAt+1);
      });
      audioTools?.stopAudio();draw();
    });
    if (voice) bind(box.querySelector('[data-poem-audio]'),'click',async()=>{
      audioTools=await import('./voices.js');
      if(dialog.isConnected && dialog.open) await audioTools.listenTo(ctx,voice,box.querySelector('[data-player]'));
    });
    bind(box.querySelector('[data-release]'),'click',async()=>{
      if(!confirm('¿Dejar el reto de hoy sin registrar minutos de poesía?')) return;
      await change(r=>{r.poetry.state='closed';});
      dialog.close();await ctx.refresh();ctx.flash('Reto cerrado. Puedes elegir otro paso para retomar el hábito.');
    });
    bind(form,'submit',async()=>{
      const actual=Number(form.elements.actual.value),understanding=form.elements.understanding.value.trim();
      if(!string(understanding,600) || !Number.isFinite(actual) || actual<=0 || actual>1440)
        throw new Error('Indica cuántos minutos practicaste y una idea que entendiste.');
      await change((r,data)=>{
        r.status='returned';r.practicedOnReturn=true;r.minutes=actual;r.speakMinutes=actual;
        r.note=understanding;
        Object.assign(r.poetry,{state:'done',completedDay:todayKey(data.settings.zone),understanding,
          oneLine:form.elements.oneLine.checked,targetMinutes:Number(form.elements.target.value)});
      });
      dialog.close();await ctx.refresh();ctx.flash('Reto guardado como práctica oral de inglés. Tu hábito figura como retomado.');
    });
  }
  dialog.addEventListener('close',()=>audioTools?.stopAudio(),{once:true});
  draw();
}
