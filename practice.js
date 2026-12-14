import * as Daily from './daily.js';
import {guideFor} from './plan.js';
import {iphoneAccess,language} from './plantilla.js';
import { esc, icon, weekDay, dayShift, todayKey } from './shared.js';
import {availablePoetry, beginPoetry, renderChallenge, validPoetryRecord, validPoetryDays, poemReadingHTML} from './poetry.js';
import {confirmFields,readConfirmation,openRecord,warmupResource,validMovement} from './record-edit.js';

const labels = { full: 'Meta completa', minimum: 'Versión mínima', returned: 'Retomado', rest: 'Descanso planificado', missed: 'No realizado' };
const meta = {
  general: { icon: 'sun', title: 'Práctica personal' },
  reading: { icon: 'book', title: 'Lectura' },
  english: { icon: 'headphones', title: 'Inglés' },
  movement: { icon: 'activity', title: 'Movimiento' }
};
const reasons = ['Distracción', 'Cansancio o sueño', 'Dolor o enfermedad', 'Carga excesiva', 'Imprevisto'];
let chosen = null;
let progressWindow = 7;
let timerInterval;
const keyFor = (day, id) => day + '|' + id;
const practiced = r => ['full', 'minimum', 'returned'].includes(r.status);
const agenda = (data, day) => data.settings.plan.filter(a => a.days.includes(weekDay(day))).sort((a, b) => a.start.localeCompare(b.start));
const numeric = n => Number(n || 0);
const dayLabel = d => d.split('-').reverse().join('/');
const fmt = n => new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(n);
const roundMinutes = ms => Math.round(ms / 6000) / 10;

function observed(element, event, action, ctx) {
  element?.addEventListener(event, async e => {
    try {
      await action(e);
    } catch (error) {
      const message = error.message || 'No se pudo guardar el cambio. Vuelve a intentarlo.';
      const dialog = element.closest('dialog[open]');
      if (dialog) {
        let alert = dialog.querySelector('[data-local-error]');
        if (!alert) {
          alert = document.createElement('p');
          alert.setAttribute('role', 'alert');
          alert.dataset.localError = '';
          dialog.append(alert);
        }
        alert.textContent = message;
        alert.scrollIntoView({ block: 'nearest' });
      } else ctx.flash(message);
    }
  });
}
function openDialog(ctx, title, content) {
  const dialog = document.createElement('dialog');
  dialog.className = 'practice-dialog';
  const heading = 'practice-dialog-' + crypto.randomUUID();
  dialog.setAttribute('aria-labelledby', heading);
  dialog.innerHTML = '<div class="pd-head"><h2 id="' + heading + '">' + esc(title) + '</h2><button type="button" class="pd-close" aria-label="Cerrar">×</button></div>' + content;
  ctx.root.append(dialog);
  dialog.querySelector('.pd-close').onclick = () => dialog.close();
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.showModal();
  return dialog;
}
function bindSubmit(ctx, parent, callback) {
  const form = parent.querySelector('form');
  observed(form, 'submit', async e => {
    e.preventDefault();
    if (!form.reportValidity() || form.dataset.busy) return;
    form.dataset.busy = '1';
    try {
      await callback(new FormData(form), form);
    } finally {
      delete form.dataset.busy;
    }
  }, ctx);
}
function getText(form, name) {
  return String(form.get(name) ?? '').trim();
}
function option(value, text, selected = false) {
  return '<option value="' + esc(value) + '"' + (selected ? ' selected' : '') + '>' + esc(text) + '</option>';
}
function field(label, name, attrs = '') {
  return '<label class="field"><span>' + esc(label) + '</span><input name="' + name + '" ' + attrs + '></label>';
}
function textarea(label, name, value = '', required = false) {
  return '<label class="field"><span>' + esc(label) + '</span><textarea name="' + name + '" rows="2" maxlength="600" ' + (required ? 'required' : '') + '>' + esc(value) + '</textarea></label>';
}
function baseRecord(day, activity) {
  return {
    day, habitId: activity.id, name: activity.name, kind: activity.kind, status: 'missed',
    minutes: 0, pages: 0, book: '', pageStart: null, pageEnd: null, idea1: '', idea2: '',
    listenMinutes: 0, speakMinutes: 0, practice: '', discomfort: '', note: '', reason: '',
    returns: 0, later: '', updatedAt: Date.now()
  };
}
function ensureFree(data) {
  if (data.session) throw new Error('Ya hay una sesión abierta. Vuelve a Hoy para continuar.');
}
function checkSession(data, id) {
  if (!data.session || data.session.id !== id) throw new Error('La sesión cambió en otra ventana. Vuelve a Hoy.');
  return data.session;
}
function noExisting(data, key) {
  if (data.records[key]) throw new Error('Esta práctica ya tiene una decisión guardada. Vuelve a Hoy.');
}
function elapsed(session, now = Date.now()) {
  const running = session.startedAt == null ? 0 : Math.max(0, now - session.startedAt);
  const total = session.elapsedMs + running;
  return session.targetMinutes === 0 ? total : Math.min(session.targetMinutes * 60000, total);
}
const optionalPractice = {
  id: 'practica',
  name: 'Mi práctica',
  kind: 'general',
  minimum: 'Elige una sola tarea y da el primer paso.'
};

function practiceIdInUse(data, day) {
  const usesId = row => row.id === optionalPractice.id;
  return data.settings.dailyPlan?.activities?.some(usesId) ||
    data.daily?.days?.[day]?.snapshot.some(usesId);
}

function practiceHelp(settings) {
  const minimum = settings.minFocusMinutes ?? 2;
  const brief = minimum ? 'el bloque breve de ' + minimum + ' min' : 'un bloque sin cuenta regresiva';
  return `<details class="practice-help">
    <summary>Cómo usar Mi práctica</summary>
    <ul>
      <li><strong>Empezar.</strong> Elige una tarea, como leer o practicar inglés. El contador muestra cuánto tiempo queda en el bloque. No programa una alarma.</li>
      <li><strong>Versión mínima.</strong> Usa ${brief} que elegiste en Mi plan.</li>
      <li><strong>Pausar y Reanudar.</strong> Detén el contador y continúa con el tiempo acumulado.</li>
      <li><strong>Finalizar bloque.</strong> Confirma qué hiciste y durante cuánto tiempo. Al llegar a cero también se pide confirmación. Las casillas del día las marcas tú.</li>
      <li><strong>Me distraje y vuelvo.</strong> Cuenta una vuelta a la tarea sin penalización. El tiempo sigue su curso.</li>
      <li><strong>Lo miro después.</strong> Escribe una idea y pulsa <strong>Guardar nota</strong>. La nota queda en la sesión y pasa al registro al confirmar. No programa una alarma ni un recordatorio.</li>
      <li><strong>Cerrar sin registrar práctica.</strong> Si confirmas el descarte, se pierden el tiempo y las notas de esta sesión. Conservas el módulo y tu historial anterior.</li>
    </ul>
  </details>`;
}

function minimumDialog(ctx, activity) {
  const minutes = ctx.data.settings.minFocusMinutes ?? 2;
  const length = minutes === 0 ? 'Sin cuenta regresiva' : 'Bloque de ' + minutes + ' min';
  const dialog = openDialog(ctx, 'Versión mínima', `
    <p class="pd-sub">${esc(activity.name)}</p>
    <p>${esc(activity.minimum)}</p>
    <p class="field-hint">${length} · Puedes terminar antes.</p>
    <button class="btn primary" data-begin>Empezar mínimo</button>`);
  observed(dialog.querySelector('[data-begin]'), 'click', () => start(ctx, activity, 'minimum'), ctx);
}

function optionalPracticeHTML(ctx, standalone = false) {
  const record = ctx.data.records[keyFor(ctx.day, optionalPractice.id)];
  const {settings} = ctx.data;
  let content;
  if (ctx.data.session) {
    content = '<button type="button" class="btn" data-go="session">Continuar mi práctica</button>';
  } else if (record) {
    content = `<div class="row">
      <span>${esc(labels[record.status])} · ${fmt(record.minutes)} min</span>
      <button type="button" class="btn" data-view-practice>Ver registro</button>
    </div>`;
  } else if (practiceIdInUse(ctx.data, ctx.day)) {
    content = '<p>Esta práctica forma parte de tu lista de hoy. Puedes revisar tus registros en Progreso.</p>';
  } else {
    content = `<div class="row">
      <button type="button" class="btn primary" data-act="start">${icon('play', 16)} Empezar</button>
      <button type="button" class="btn" data-act="minimum">Versión mínima</button>
    </div>`;
  }
  const title = standalone ? (record ? 'Registro de hoy' : 'Temporizador') : 'Mi práctica';
  const subtitle = standalone && !record ? 'Elige una tarea y dedica ' + settings.focusMinutes + ' min a practicar con atención.' :
    'Práctica opcional de concentración' + (record ? '' : ' · ' + settings.focusMinutes + ' min');
  return `<section class="card optional-practice" data-optional-practice aria-labelledby="optional-title">
    <div class="optional-top">
      <div>
        <h2 id="optional-title">${icon('clock', 20)} ${title}</h2>
        <p>${esc(subtitle)}</p>
      </div>
      ${content}
    </div>
    ${practiceHelp(settings)}
  </section>`;
}

function bindOptionalPractice(ctx) {
  const card = ctx.root.querySelector('[data-optional-practice]');
  observed(card.querySelector('[data-act="start"]'), 'click', () => start(ctx, optionalPractice, 'full'), ctx);
  observed(card.querySelector('[data-act="minimum"]'), 'click', () => minimumDialog(ctx, optionalPractice), ctx);
  observed(card.querySelector('[data-view-practice]'), 'click', () => {
    showRecord(ctx, ctx.data.records[keyFor(ctx.day, optionalPractice.id)]);
  }, ctx);
}

async function start(ctx, activity, mode) {
  const day = ctx.day;
  await ctx.save(data => {
    ensureFree(data);
    if (todayKey(data.settings.zone) !== day) throw new Error('Cambió la fecha. Vuelve a Hoy antes de empezar.');
    if (activity === optionalPractice && practiceIdInUse(data, day)) {
      throw new Error('Esta actividad ya forma parte de la lista diaria. Vuelve a Hoy para revisar el plan.');
    }
    noExisting(data, keyFor(day, activity.id));
    data.session = {
      id: crypto.randomUUID(), day, habitId: activity.id, name: activity.name, kind: activity.kind,
      minimum: activity.minimum, mode, targetMinutes: mode === 'minimum' ? (data.settings.minFocusMinutes ?? 2) : data.settings.focusMinutes, elapsedMs: 0,
      startedAt: Date.now(), returns: 0, later: '', finishing: false
    };
  });
  ctx.root.querySelector('dialog[open]')?.close();
  await ctx.go('session', true);
}

// Borradores locales a esta pestaña. Los datos confirmados siguen en IndexedDB.
// El id evita mezclar el texto de un bloque con el de una práctica posterior.
const drafts = new Map();
function sessionDraft(s) {
  const key = 'neurox-practice-' + s.id;
  if (!drafts.has(key)) {
    let saved;
    try { saved = JSON.parse(sessionStorage.getItem(key)); } catch { /* Solo en memoria */ }
    drafts.set(key, saved && typeof saved === 'object' ? saved : {});
  }
  return drafts.get(key);
}
export function hasPracticeDraft(session) {
  if (!session) return false;
  const draft = sessionDraft(session);
  return Boolean(draft.fields || (draft.later != null && draft.later !== session.later));
}
function writeDraft(s, value) {
  const key = 'neurox-practice-' + s.id;
  if (value) drafts.set(key, value);
  else drafts.delete(key);
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify(value));
    else sessionStorage.removeItem(key);
  } catch { /* El borrador en memoria sigue disponible al navegar. */ }
}
function bindConfirmationDraft(form, session) {
  form.dataset.sessionDraft = '';
  const draft = sessionDraft(session);
  const fields = [...form.elements].filter(field => field.name);
  for (const field of fields) {
    if (!Object.hasOwn(draft.fields || {}, field.name)) continue;
    const value = draft.fields[field.name];
    if (field.type === 'checkbox') field.checked = value === true;
    else field.value = value;
  }
  const remember = () => {
    draft.base ??= session.later;
    draft.later = form.elements.namedItem('later').value;
    draft.fields = Object.fromEntries(fields.map(field =>
      [field.name, field.type === 'checkbox' ? field.checked : field.value]));
    writeDraft(session, draft);
  };
  form.addEventListener('input', remember);
  form.addEventListener('change', remember);
}

function confirmation(ctx, activity, session = null) {
  const mode = session?.mode ?? 'full';
  const minutes = session ? roundMinutes(elapsed(session)) : null;
  const draft = session && sessionDraft(session);
  const conflict = draft?.later != null && draft.base !== session.later && draft.later !== session.later;
  const later = session ? textarea('Lo miro después', 'later', draft?.later ?? session.later) +
    (conflict ? '<p>Otra pestaña guardó esta nota</p><blockquote>' + esc(session.later) +
      '</blockquote><label><input type="checkbox" required> Revisé ambas notas y conservaré el texto del campo.</label>' : '') : '';
  const content = '<p class="pd-sub">' + esc(activity.name) + ' · ' + esc(dayLabel(session?.day ?? ctx.day)) + '</p><form>' +
    '<label class="field"><span>Qué alcancé</span><select name="status">' + option('full', 'Mi meta completa', mode === 'full') + option('minimum', 'Mi versión mínima', mode === 'minimum') + '</select></label>' +
    confirmFields(activity, minutes, ctx.data.settings) + later + '<button class="btn primary" type="submit">' + icon('check', 16) + ' Confirmar práctica</button></form>';
  const panel = session ? ctx.root.querySelector('[data-confirmation]') : openDialog(ctx, 'Registrar lo que hice', content);
  if (session) {
    panel.innerHTML = '<h2>¿Qué practicaste?</h2>' + content;
    bindConfirmationDraft(panel.querySelector('form'), session);
  }
  bindSubmit(ctx, panel, async f => {
    const values = readConfirmation(activity, f);
    const day = session?.day ?? ctx.day;
    await ctx.save(data => {
      const latest=session ? checkSession(data, session.id) : null;
      if (!session && data.session && data.session.habitId === activity.id && data.session.day === day)
        throw new Error('Termina esta práctica desde el temporizador para registrar el bloque.');
      if (latest && latest.later !== session.later && latest.later !== f.get('later'))
        throw new Error('La nota cambió en otra pestaña. Vuelve a abrir la práctica para revisar el texto.');
      if (latest && !latest.finishing && (latest.startedAt!==session.startedAt || latest.elapsedMs!==session.elapsedMs)) {
        throw new Error('El temporizador cambió mientras completabas el registro. Conserva tu texto y revisa el bloque actualizado.');
      }
      const key = keyFor(day, activity.id);
      noExisting(data, key);
      data.records[key] = { ...baseRecord(day, activity), ...values, status: f.get('status'), later: session ? f.get('later') : '', returns: latest?.returns ?? 0 };
      if (session) data.session = null;
    });
    if (session) writeDraft(session, null);
    else panel.close();
    chosen = null;
    await ctx.refresh();
    const dailyOrOptional = activity.id === optionalPractice.id || dailyEnabled(ctx.data);
    ctx.flash(dailyOrOptional ? 'Práctica guardada' : 'Práctica registrada. Tu propuesta está disponible en Recompensas.');
  });
}

const practicedReturns = new Set(['Leí un párrafo', 'Repetí tres frases', 'Hice una práctica breve']);
function resumeChoices(kind) {
  return ({
    reading: ['Preparé el libro', 'Leí un párrafo'], english: ['Repetí tres frases'],
    movement: ['Preparé el espacio para mi próxima práctica', 'Hice una práctica breve'],
    general: ['Preparé mi próxima práctica', 'Hice una práctica breve']
  }[kind] || []).concat(['Fijé el siguiente momento']);
}
function openRecovery(ctx, record) {
  if (record.poetry?.state==='open') {
    renderChallenge(ctx,record,openDialog(ctx,ctx.data.settings.poetry.label,''));
    return;
  }
  const poemButton=!record.poetry && availablePoetry(ctx.data,ctx.day) ? '<button class="btn" type="button" data-poem>Leer poesía en inglés</button>' : '';
  const dialog = openDialog(ctx, 'Volver a ' + record.name, '<form class="form-stack"><label class="field"><span>Lo que realmente hice</span><select name="action">' +
    resumeChoices(record.kind).map(t => option(t, t)).join('') + '</select></label>' + field('Minutos realizados', 'minutes', 'type="number" min="0" max="1440" step="any" value="0" required') +
    textarea('Detalle o siguiente momento', 'note') + '<div class="row"><button class="btn primary" type="submit">' + icon('rotate-ccw', 16) + ' Retomé</button>'+poemButton+'<button class="btn quiet" type="button" data-rest>Descanso necesario</button></div></form>');
  observed(dialog.querySelector('[data-poem]'),'click',async()=>{
    const key=keyFor(record.day,record.habitId);
    await ctx.save(data=>{
      if(JSON.stringify(data.records[key])!==JSON.stringify(record)) throw new Error('El registro cambió. Vuelve a abrirlo para continuar.');
      beginPoetry(data,data.records[key]);
    });
    dialog.close();await ctx.refresh();openRecovery(ctx,ctx.data.records[key]);
  },ctx);
  const action=dialog.querySelector('[name=action]'), mins=dialog.querySelector('[name=minutes]');
  const updateMinutes=()=>{
    mins.disabled=!practicedReturns.has(action.value);
    if(mins.disabled) mins.value='0';
  };
  action.addEventListener('change',updateMinutes);updateMinutes();
  const write = async (status, values = {}) => {
    await ctx.save(data => {
      const current = data.records[keyFor(record.day, record.habitId)];
      if (current?.status !== 'missed' || JSON.stringify(current)!==JSON.stringify(record)) throw new Error('Esta práctica ya fue actualizada. Vuelve a abrirla para continuar.');
      Object.assign(current, values, { status, updatedAt: Date.now() });
    });
    dialog.close();
    await ctx.refresh();
    ctx.flash(status === 'rest' ? 'Descanso registrado.' : 'Guardaste lo que hiciste al retomar.');
  };
  observed(dialog.querySelector('[data-rest]'), 'click', () => write('rest'), ctx);
  bindSubmit(ctx, dialog, f => {
    const action = getText(f, 'action');
    return write('returned', { note: [action, getText(f, 'note')].filter(Boolean).join(' · '),
      practicedOnReturn: practicedReturns.has(action), minutes: practicedReturns.has(action) ? numeric(f.get('minutes')) : 0 });
  });
}
async function recordRest(ctx, day, activity, reason = '') {
  await ctx.save(data => {
    if (data.session?.habitId === activity.id && data.session.day === day) throw new Error('Hay una sesión de esta actividad en curso.');
    const key = keyFor(day, activity.id);
    noExisting(data, key);
    data.records[key] = { ...baseRecord(day, activity), status: 'rest', reason };
  });
  chosen = null;
  await ctx.refresh();
  ctx.flash('Descanso guardado para ' + activity.name + '.');
}
function miss(ctx, activity) {
  const poemButton=availablePoetry(ctx.data,ctx.day)?'<button class="btn" type="button" data-poem>Leer poesía en inglés</button>':'';
  const dialog = openDialog(ctx, 'Hoy no pude', '<p class="pd-sub">' + esc(activity.name) + '</p><form class="form-stack"><label class="field"><span>Motivo opcional</span><select name="reason">' + option('', 'Prefiero no indicarlo') + reasons.map(r => option(r, r)).join('') + '</select></label><div class="row"><button class="btn primary" type="submit">Guardar</button>'+poemButton+'<button class="btn quiet" type="button" data-rest>Descanso necesario</button></div></form>');
  observed(dialog.querySelector('[data-rest]'), 'click', async () => { await recordRest(ctx, ctx.day, activity, dialog.querySelector('select').value); if (dialog.open) dialog.close(); }, ctx);
  const saveMiss=async (f,poetry)=>{
    const key = keyFor(ctx.day, activity.id);
    await ctx.save(data => {
      if (data.session?.habitId === activity.id && data.session.day === ctx.day) throw new Error('Hay una sesión de esta actividad en curso.');
      noExisting(data, key);
      data.records[key] = { ...baseRecord(ctx.day, activity), reason: getText(f, 'reason') };
      if(poetry) beginPoetry(data,data.records[key]);
    });
    dialog.close();
    chosen = null;
    await ctx.refresh();
    openRecovery(ctx, ctx.data.records[key]);
  };
  bindSubmit(ctx,dialog,f=>saveMiss(f,false));
  observed(dialog.querySelector('[data-poem]'),'click',()=>saveMiss(new FormData(dialog.querySelector('form')),true),ctx);
}
function activityIcon(activity, size = 20) {
  return icon(meta[activity.kind]?.icon ?? 'sun', size);
}
function hero(activity, focus) {
  return '<article class="next-practice"><div class="neuro-orbit" aria-hidden="true"><div class="orbit-grid"></div><div class="orbit or-1"></div><div class="orbit or-2"></div><div class="orbit or-3"></div><div class="orbit or-4"></div><div class="orbit-core">' + activityIcon(activity, 32) + '</div></div>' +
    '<div class="next-text"><div class="next-kicker"><i></i> SIGUIENTE PRÁCTICA</div><h2>' + esc(activity.name) + '</h2><div class="hero-meta"><span>' + icon('clock', 15) + ' ' + esc(activity.start) + ' – ' + esc(activity.end) + '</span><b></b><span>Foco de ' + esc(focus) + ' min</span></div>' +
    '<div class="hero-actions"><button class="btn nx-start" data-act="start">' + icon('play', 16) + ' Empezar</button><button class="btn nx-min" data-act="minimum">Versión mínima</button></div></div>' +
    '<div class="hero-footer"><button data-act="done">' + icon('check', 16) + ' Hecho</button><button data-act="miss">Hoy no pude</button><button data-act="rest">' + icon('moon', 15) + ' Descanso necesario</button></div></article>';
}
function showRecord(ctx, record) {
  openRecord(ctx, record, labels, openDialog, validRecord);
}
function openIphoneAccess(ctx) {
  const {url,qrPng}=iphoneAccess;
  const dialog=openDialog(ctx,'Escanea y abre NEUROX en tu iPhone',`
    <div class="iphone-qr"><img src="${esc(qrPng)}" alt="Código QR para abrir NEUROX en el iPhone"></div>
    <div class="iphone-link">
      <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>
      <button type="button" class="btn" data-copy-link>${icon('copy',16)} Copiar enlace</button>
      <span role="status" aria-live="polite"></span>
    </div>
    <p>Si ya tienes el cerebro azul en el iPhone, abre ese icono con conexión. Si falta la lista, toca <strong>Aplicar mi plan diario</strong> y elige tu JSON privado.</p>
    <p class="field-hint">Para el primer acceso, escanea el QR con la Cámara, abre el enlace en Safari y elige Compartir → Añadir a pantalla de inicio.</p>
    <p class="iphone-note">El QR abre NEUROX. Los registros y las voces permanecen en cada dispositivo.</p>`);
  dialog.classList.add('iphone-dialog');
  dialog.querySelector('.pd-close').textContent='Cerrar';
  const status=dialog.querySelector('[role="status"]');
  dialog.querySelector('[data-copy-link]').onclick=async () => {
    try {
      await navigator.clipboard.writeText(url);
      status.textContent='Enlace copiado.';
    } catch {
      const link=dialog.querySelector('a');
      link.focus();
      const selected=document.createRange();
      selected.selectNodeContents(link);
      const selection=getSelection();
      selection.removeAllRanges();
      selection.addRange(selected);
      status.textContent='Enlace seleccionado. Pulsa ⌘C para copiarlo.';
    }
  };
  dialog.addEventListener('close',() => {
    if (!ctx.root.querySelector('[data-open-iphone]')) return;
    if (dialog.dataset.refresh) renderToday(ctx);
    ctx.root.querySelector('[data-open-iphone]')?.focus({preventScroll:true});
  },{once:true});
}
function agendaHtml(items, records, selected, day) {
  if (!items.length) return '<p class="muted">Puedes añadir franjas en Plan.</p>';
  return items.map(item => {
    const r = records[keyFor(day, item.id)];
    const active = selected?.id === item.id;
    const tail = r ? (r.status === 'missed' ? 'Retomar' : labels[r.status]) : (active ? 'Siguiente' : (item.track ? 'Elegir' : ''));
    const tag = item.track || r ? 'button' : 'div';
    return '<' + tag + (tag === 'button' ? ' type="button" data-item="' + esc(item.id) + '" aria-label="' + esc(item.name + ', ' + (tail || 'elegir')) + '"' : '') + ' class="agenda-line' + (active ? ' is-next' : '') + '">' +
      '<time>' + esc(item.start) + '</time><span class="agenda-icon ai-' + esc(item.kind) + '">' + activityIcon(item, 17) + '</span><strong>' + esc(item.name) + '</strong>' +
      '<span class="agenda-tail' + (active ? ' is-selected' : '') + '">' + esc(tail) + '</span></' + tag + '>';
  }).join('');
}
function importPlanCTA() {
  return `<aside class="plan-import-notice">
    <p>Elige una vez tu archivo JSON privado de NEUROX para ver las actividades de cada día.</p>
    <button type="button" class="btn primary" data-apply-plan>${icon('upload', 16)} Aplicar mi plan diario</button>
  </aside>`;
}

function todayHeader(ctx, extra = '') {
  return `<header class="page-head today-head daily-head">
    <div>
      <h1>Hoy</h1>
      <p class="day-date"><time datetime="${esc(ctx.day)}">${esc(ctx.dateLabel)}</time></p>
      ${extra}
    </div>
    ${iphoneAccess ? `<button type="button" class="btn iphone-open" data-open-iphone aria-haspopup="dialog">${icon('globe', 17)} Abrir en mi iPhone</button>` : ''}
  </header>`;
}

export function renderToday(ctx) {
  clearInterval(timerInterval);
  const iphoneDialog=ctx.root.querySelector('dialog.iphone-dialog[open]');
  if (iphoneDialog) {
    iphoneDialog.dataset.refresh='pending';
    return;
  }
  if (dailyEnabled(ctx.data)) return renderDailyToday(ctx);
  const { settings, records } = ctx.data;
  const poemInProgress=Object.values(records).find(r=>r.poetry?.state==='open');
  const items = agenda(ctx.data, ctx.day);
  const generic = settings.plan.length === 1 && settings.plan[0].id === optionalPractice.id
    && settings.plan[0].kind === 'general' && !poemInProgress;
  const planNotice = importPlanCTA();
  if (generic) {
    ctx.root.innerHTML = todayHeader(ctx) + planNotice + optionalPracticeHTML(ctx);
    observed(ctx.root.querySelector('[data-open-iphone]'), 'click', () => openIphoneAccess(ctx), ctx);
    bindOptionalPractice(ctx);
    return;
  }
  const tracked = items.filter(i => i.track);
  const pending = tracked.filter(i => !records[keyFor(ctx.day, i.id)]);
  const next = pending.find(a => a.id === chosen) || pending[0];
  const done = tracked.filter(i => records[keyFor(ctx.day, i.id)]?.status === 'full').length;
  const calendarNumber = Math.floor(Date.parse(ctx.day + 'T12:00:00Z') / 86400000);
  const tips = settings.tips;
  const tip = tips.length ? tips[calendarNumber % tips.length] : null;
  const tipCard = settings.showTip && tip ? '<article class="tip-card"><span class="tip-glyph">' + icon('lightbulb', 22) + '</span><p class="eyebrow">Consejo del día</p><p class="tip-text">' + esc(tip.text) + '</p><span class="tip-moment">' + esc(tip.moment) + '</span></article>' : '';
  const beforePlan = ctx.day < settings.startDate ? '<p class="before-plan">' + icon('calendar', 14) + ' Inicio previsto el ' + esc(dayLabel(settings.startDate)) + '. Hoy puedes practicar por anticipado.</p>' : '';
  ctx.root.innerHTML = todayHeader(ctx, beforePlan) +
    planNotice +
    (next ? hero(next, settings.focusMinutes) : '<article class="next-practice day-closed"><div class="next-text"><div class="next-kicker"><i></i> PRÁCTICAS DE HOY</div><h2>' + (tracked.length ? 'Jornada registrada' : 'Día libre') + '</h2><p>' + (tracked.length ? 'Puedes consultar cada registro en tu agenda.' : 'Tu plan deja este día libre de bloques de práctica.') + '</p></div></article>') +
    (next?.kind === 'movement' ? warmupResource(settings) : '') +
    '<div class="today-grid"><section class="card agenda-card"><div class="section-title"><h2>Agenda de hoy</h2><span class="agenda-count">' + tracked.length + (tracked.length === 1 ? ' práctica' : ' prácticas') + '</span></div><div class="agenda-rows">' +
    agendaHtml(items, records, next, ctx.day) + '</div></section><div class="today-side"><article class="card today-count"><div class="section-title"><h2>Metas completas</h2>' + icon('flag', 18) + '</div><div class="count-value">' + done + '<small> / ' + tracked.length + '</small></div><progress aria-label="Metas completas hoy" max="' + (tracked.length || 1) + '" value="' + done + '"></progress><p>Prácticas con objetivo completo hoy</p></article>' + tipCard + '</div></div>';
  observed(ctx.root.querySelector('[data-open-iphone]'),'click',()=>openIphoneAccess(ctx),ctx);
  if (ctx.data.session) {
    ctx.root.querySelector('.hero-actions')?.replaceChildren();
    ctx.root.querySelector('.hero-actions')?.insertAdjacentHTML('beforeend',
      '<button class="btn nx-start" data-go="session">Continuar mi práctica</button>');
  }
  if (poemInProgress) {
    const resume=document.createElement('button');
    resume.type='button';resume.className='btn';resume.dataset.resumePoem='';
    resume.textContent='Continuar '+settings.poetry.label.toLocaleLowerCase('es')+' · '+poemInProgress.poetry.poem.title;
    ctx.root.querySelector('.page-head').append(resume);
    observed(resume,'click',()=>openRecovery(ctx,poemInProgress),ctx);
  }
  if (next) {
    const actions = {
      start: () => start(ctx, next, 'full'),
      minimum: () => minimumDialog(ctx, next),
      done: () => confirmation(ctx, next),
      miss: () => miss(ctx, next),
      rest: () => recordRest(ctx, ctx.day, next)
    };
    ctx.root.querySelectorAll('[data-act]').forEach(b => observed(b, 'click', actions[b.dataset.act], ctx));
  }
  ctx.root.querySelectorAll('[data-item]').forEach(b => observed(b, 'click', () => {
    const id = b.dataset.item;
    const r = records[keyFor(ctx.day, id)];
    if (r) return r.status === 'missed' ? openRecovery(ctx, r) : showRecord(ctx, r);
    chosen = id;
    renderToday(ctx);
    const startButton = ctx.root.querySelector('[data-act="start"]');
    startButton?.focus({ preventScroll: true });
    startButton?.scrollIntoView({ block: 'nearest' });
  }, ctx));
}

export function renderSession(ctx, s = ctx.data.session) {
  clearInterval(timerInterval);
  if (!s) {
    const previous = Object.values(ctx.data.records)
      .filter(r => r.habitId === optionalPractice.id && r.day < ctx.day)
      .sort((a,b) => b.day.localeCompare(a.day));
    ctx.root.innerHTML = `
      <header class="page-head practice-head">
        <div><h1>Mi práctica</h1><p class="day-date">${esc(ctx.dateLabel)}</p></div>
        <button type="button" class="btn" data-go="today">Volver a Hoy</button>
      </header>
      ${optionalPracticeHTML(ctx, true)}
      <section class="card practice-past">
        <div class="section-title"><h2>Mis prácticas anteriores</h2>
          <button class="btn quiet" type="button" data-go="progress">Ver progreso ${icon('chevron-right',16)}</button>
        </div>
        ${previous.length ? historyList(previous.slice(0, 5)) :
          '<p>Los bloques que confirmes se guardarán con la fecha en que empezaste.</p>'}
      </section>`;
    bindOptionalPractice(ctx);
    const history = ctx.root.querySelector('.practice-past');
    observed(history, 'click', e => {
      const button=e.target.closest('[data-record]');
      if (button) showRecord(ctx, ctx.data.records[button.dataset.record]);
    },ctx);
    return;
  }
  const activity = { id: s.habitId, name: s.name, kind: s.kind };
  const free = s.targetMinutes === 0;
  const isDone = s.finishing || (!free && elapsed(s) >= s.targetMinutes * 60000);
  const head = '<button type="button" class="btn quiet" data-go="today">Volver a Hoy</button><header class="page-head"><p class="eyebrow">Sesión de práctica</p><h1>' + esc(s.name) + '</h1><p class="day-date">' + esc(dayLabel(s.day)) + (s.mode === 'minimum' ? ' · Versión mínima' : '') + '</p></header>';
  if (isDone) {
    ctx.root.innerHTML = head + '<section class="card session-confirm" data-confirmation></section><button class="btn quiet abandon" data-abandon>Cerrar sin registrar práctica</button>';
    confirmation(ctx, activity, s);
    bindAbandon(ctx, s);
    return;
  }
  const paused = s.startedAt == null;
  ctx.root.innerHTML = head + '<section class="next-practice session-clock"><div class="next-text"><div class="next-kicker"><i></i>' + (paused ? ' EN PAUSA' : ' BLOQUE EN CURSO') +
    '</div><div class="countdown" role="timer" aria-label="' + (free ? 'Tiempo transcurrido' : 'Tiempo restante') + '"></div><div class="session-target">' + (free ? 'Sin cuenta regresiva' : 'Bloque de ' + esc(s.targetMinutes) + ' min') + (s.mode === 'minimum' ? ' · ' + esc(s.minimum) : '') +
    '</div><div class="hero-actions"><button class="btn nx-start" data-toggle>' + icon(paused ? 'play' : 'pause', 16) + (paused ? ' Reanudar' : ' Pausar') + '</button><button class="btn nx-min" data-finish>Finalizar bloque</button></div></div></section>' +
    (s.kind === 'movement' ? warmupResource(ctx.data.settings) : '') +
    '<section class="card focus-notes"><h2>Durante el bloque</h2><div><button class="btn quiet" data-return>' + icon('rotate-ccw', 16) + ' Me distraje y vuelvo</button><span class="muted"> Vueltas al foco: <b data-returns>' + s.returns + '</b></span></div>' +
    '<label class="field"><span>Lo miro después</span><textarea rows="2" maxlength="600" data-later data-session-draft>' + esc(s.later) + '</textarea></label><button class="btn quiet" data-save-note>Guardar nota</button></section><button class="btn quiet abandon" data-abandon>Cerrar sin registrar práctica</button>';
  if (s.habitId === optionalPractice.id) {
    ctx.root.insertAdjacentHTML('beforeend', practiceHelp(ctx.data.settings));
  }
  const counter = ctx.root.querySelector('.countdown');
  const note = ctx.root.querySelector('[data-later]');
  const localDraft = sessionDraft(s);
  let noteBase = localDraft.later === s.later ? s.later : localDraft.base ?? s.later;
  note.value = localDraft.later ?? s.later;
  note.addEventListener('input', () => {
    writeDraft(s, {base: noteBase, later: note.value.slice(0, 600)});
  });
  const showNoteConflict=stored=>{
    ctx.root.querySelector('[data-note-conflict]')?.remove();
    const section=document.createElement('section');
    section.dataset.noteConflict='';
    section.innerHTML='<h3>Nota guardada en otra pestaña</h3><blockquote></blockquote><p>Compara este texto con tu borrador. Puedes combinarlos en «Lo miro después».</p><button type="button" class="btn">He comparado las notas</button>';
    section.querySelector('blockquote').textContent=stored || '(Nota vacía)';
    section.querySelector('button').onclick=()=>{
      noteBase=stored;
      writeDraft(s,{base:stored, later:note.value.slice(0,600)});
      section.remove();
      note.focus();
      ctx.flash('Guarda la nota cuando el borrador contenga la versión que quieras conservar.');
    };
    note.closest('label').after(section);
  };
  if (s.later !== noteBase && s.later !== note.value) showNoteConflict(s.later);
  const change = async (fn, checkClock=true) => {
    const draft=note.value.slice(0,600), base=noteBase;
    let conflicting;
    try {
      await ctx.save(data=>{
        const active=checkSession(data,s.id);
        if (checkClock && (active.finishing!==s.finishing || active.startedAt!==s.startedAt || active.elapsedMs!==s.elapsedMs)) {
          throw new Error('El temporizador cambió en otra pestaña. Guarda primero tu nota para actualizar la sesión.');
        }
        if (draft!==base) {
          if (active.later!==base && active.later!==draft) {
            conflicting=active.later;
            throw new Error('Hay dos versiones de la nota. Revisa ambas antes de guardar.');
          }
          active.later=draft;
        }
        fn(active);
      });
    } catch(error) {
      if (conflicting!==undefined) showNoteConflict(conflicting);
      throw error;
    }
    if (note.value === draft) writeDraft(s, null);
    else writeDraft(s, {base:draft, later:note.value.slice(0,600)});
    if (note.isConnected) await ctx.refresh();
  };
  const refreshTime = () => {
    if (!counter.isConnected) { clearInterval(clock); return; }
    const seconds = free ? Math.floor(elapsed(s) / 1000) : Math.ceil((s.targetMinutes * 60000 - elapsed(s)) / 1000);
    counter.textContent = String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
    if (!free && seconds <= 0 && !counter.dataset.finishing) {
      counter.dataset.finishing = '1';
      clearInterval(clock);
      change(active => { active.elapsedMs = elapsed(active); active.startedAt = null; active.finishing = true; })
        .catch(error => { delete counter.dataset.finishing; ctx.flash(error.message); });
    }
  };
  const clock = timerInterval = setInterval(refreshTime, 350);
  refreshTime();
  observed(ctx.root.querySelector('[data-toggle]'), 'click', () => change(active => {
    if (paused && active.startedAt == null) active.startedAt = Date.now();
    if (!paused && active.startedAt != null) { active.elapsedMs = elapsed(active); active.startedAt = null; }
  }), ctx);
  observed(ctx.root.querySelector('[data-finish]'), 'click', () => change(active => {
    active.elapsedMs = elapsed(active); active.startedAt = null; active.finishing = true;
  }), ctx);
  observed(ctx.root.querySelector('[data-return]'), 'click', async () => {
    await ctx.save(data=>{
      const active=checkSession(data,s.id);
      if (active.finishing) throw new Error('El bloque ya terminó. Revisa la sesión para confirmar lo practicado.');
      active.returns+=1;
    });
    const count=ctx.root.querySelector('[data-returns]');
    if (count && ctx.data.session) count.textContent=ctx.data.session.returns;
  }, ctx);
  observed(ctx.root.querySelector('[data-save-note]'), 'click', async () => {
    await change(() => {}, false); ctx.flash('Nota guardada para después.');
  }, ctx);
  bindAbandon(ctx, s);
}
function bindAbandon(ctx, s) {
  observed(ctx.root.querySelector('[data-abandon]'), 'click', () => {
    const expected=JSON.stringify(ctx.data.session);
    const dialog = openDialog(ctx, '¿Cerrar este bloque?', '<p>Se descartarán el tiempo y las notas de esta sesión. Para conservar lo practicado, vuelve y finaliza el bloque.</p><div class="row"><button class="btn quiet" data-back>Volver</button><button class="btn" data-clear>Descartar sesión</button></div>');
    dialog.querySelector('[data-back]').onclick = () => dialog.close();
    observed(dialog.querySelector('[data-clear]'), 'click', async () => {
      await ctx.save(data => {
        const active=checkSession(data,s.id);
        if (JSON.stringify(active)!==expected) throw new Error('El bloque cambió en otra pestaña. Vuelve a revisarlo antes de descartarlo.');
        data.session=null;
      });
      writeDraft(s, null);
      dialog.close();
      await ctx.refresh();
    }, ctx);
  }, ctx);
}

function summarize(records,startDay,endDay) {
  const counts = Object.fromEntries(Object.keys(labels).map(k => [k, 0]));
  const days = new Set();
  let minutes = 0, pages = 0, internalReturns = 0, poetryMinutes=0, sessions=0, notes=0;
  for (const r of records) {
    if(r.day>=startDay && r.day<=endDay) counts[r.status]++;
    if (!practiced(r) || (r.status === 'returned' && r.practicedOnReturn === false)) continue;
    const poem=r.poetry?.state==='done', practiceDay=poem ? r.poetry.completedDay : r.day;
    if(practiceDay<startDay || practiceDay>endDay) continue;
    days.add(practiceDay);
    if(poem) poetryMinutes+=r.speakMinutes;
    sessions++;
    if (r.note || r.later || r.idea1 || r.idea2) notes++;
    minutes += r.minutes;
    pages += r.pages;
    internalReturns += r.returns;
  }
  return { counts, minutes, pages, days: days.size, internalReturns, poetryMinutes, sessions, notes };
}
function historyList(list) {
  return list.map(r => {
    const poem=r.poetry?.state==='done', kind=poem?'english':r.kind;
    const duration=fmt(r.minutes)+(poem?' min de inglés oral':' min');
    return '<button class="history-line" type="button" data-record="'+esc(keyFor(r.day,r.habitId))+'"><span class="agenda-icon ai-'+esc(kind)+'">'+
      activityIcon({kind},17)+'</span><span><strong>'+esc(r.name)+'</strong><small>'+esc(dayLabel(r.day))+' · '+esc(duration)+'</small></span><em>'+labels[r.status]+'</em></button>';
  }).join('');
}
export function renderProgress(ctx) {
  const startDay = dayShift(ctx.day, -(progressWindow - 1));
  const rows = Object.values(ctx.data.records).filter(r => r.day >= startDay && r.day <= ctx.day).sort((a, b) => b.day.localeCompare(a.day) || b.updatedAt - a.updatedAt);
  const { counts, minutes, pages, days, internalReturns, poetryMinutes, sessions, notes } = summarize(Object.values(ctx.data.records),startDay,ctx.day);
  const week = dayShift(ctx.day, -((weekDay(ctx.day) + 6) % 7));
  const review = ctx.data.reviews[week];
  const stat = (name, value, symbol) => '<div class="card stat-box"><span class="stat-glyph">' + icon(symbol, 19) + '</span><strong>' + esc(fmt(value)) + '</strong><span>' + esc(name) + '</span></div>';
  const outcomes = Object.entries(labels).map(([k, label]) => '<div class="outcome-line"><span class="status-dot status-' + k + '"></span><span>' + label + '</span><b>' + counts[k] + '</b></div>').join('');
  const history = historyList(rows);
  ctx.root.innerHTML = `
    <header class="page-head"><h1>Progreso</h1><p class="day-date">${esc(ctx.dateLabel)}</p></header>
    <div class="daily-progress-section">
      ${dailyEnabled(ctx.data) ? dailyProgressHTML(ctx.data, ctx.day) : importPlanCTA()}
    </div>
    <section class="practice-summary" data-practice-progress>
      <h2>Mis prácticas</h2>
      <p>Las sesiones del temporizador y tus registros se cuentan aparte de las casillas de Hoy.</p>
      <p class="field-hint">${dayLabel(startDay)} – ${dayLabel(ctx.day)}</p>
      <div class="window-select" aria-label="Periodo de las prácticas">
        ${[7,28].map(n=>`<button type="button" data-window="${n}" aria-pressed="${n===progressWindow}">${n} días</button>`).join('')}
      </div>
      <div class="stats-strip">
        ${stat('Sesiones registradas',sessions,'calendar')}
        ${stat('Minutos de práctica',minutes,'clock')}
        ${stat('Páginas leídas',pages,'book')}
        ${stat('Vueltas al foco',internalReturns,'rotate-ccw')}
      </div>
      <p class="field-hint">${notes} ${notes === 1 ? 'sesión con notas' : 'sesiones con notas'} · ${days} ${days === 1 ? 'día de práctica' : 'días de práctica'}. Abre un registro para consultar sus notas o corregirlo.</p>
    </section>
    ${dailyHistoryHTML(ctx.data)}
    <section class="card history-card">
      <h2>Historial de prácticas</h2>
      ${history || '<p class="muted">Aún no hay registros en este periodo.</p>'}
      <details><summary>Consultar otra fecha</summary>
        <label class="field">Fecha del registro<input type="date" data-history-day></label>
        <div data-history-results aria-live="polite"></div>
      </details>
    </section>
    <div class="progress-panels">
      <section class="card">
        <h2>Resultados de las prácticas</h2>
        <p class="field-hint">Incluye también descansos y prácticas sin realizar en este periodo.</p>
        ${outcomes}
        ${poetryMinutes ? `<p class="field-hint">Poesía en inglés oral · ${fmt(poetryMinutes)} min incluidos en el tiempo practicado.</p>` : ''}
      </section>
      <section class="card">
        <h2>Revisión semanal</h2>
        <p class="field-hint">Semana del ${dayLabel(week)}</p>
        <form class="form-stack">
          <label class="field"><span>Para esta semana quiero</span><select name="decision">
            ${[['mantener','Mantener la carga'],['reducir','Reducir la carga'],['ajustar','Ajustar la carga']].map(([v,t]) => option(v,t,review?.decision === v)).join('')}
          </select></label>
          ${textarea('Qué me funcionó y qué cambiaría', 'note', review?.note ?? '')}
          <div class="row"><button class="btn primary" type="submit">Guardar revisión</button><button class="btn quiet" type="button" data-plan>Editar plan</button></div>
        </form>
      </section>
    </div>`;
  ctx.root.querySelectorAll('[data-daily-history]').forEach(b=>observed(b,'click',()=>openDailyHistory(ctx,b.dataset.dailyHistory),ctx));
  ctx.root.querySelectorAll('[data-window]').forEach(b => observed(b, 'click', () => { progressWindow = Number(b.dataset.window); renderProgress(ctx); }, ctx));
  const historyPanel = ctx.root.querySelector('.history-card');
  observed(historyPanel, 'click', e => {
    const button=e.target.closest('[data-record]');
    if(button) showRecord(ctx,ctx.data.records[button.dataset.record]);
  },ctx);
  observed(historyPanel.querySelector('[data-history-day]'),'change',e=>{
    const records=Object.values(ctx.data.records).filter(r=>r.day===e.target.value);
    historyPanel.querySelector('[data-history-results]').innerHTML=historyList(records)||'<p class="muted">Sin registros para esa fecha.</p>';
  },ctx);
  observed(ctx.root.querySelector('[data-plan]'), 'click', () => ctx.go('plan'), ctx);
  bindSubmit(ctx, ctx.root, async f => {
    const updated = { day: week, decision: f.get('decision'), note: getText(f, 'note'), dateSaved: Date.now() };
    await ctx.save(data => {
      if (JSON.stringify(data.reviews[week])!==JSON.stringify(review)) throw new Error('La revisión cambió en otra pestaña. Copia tu borrador antes de cargar la versión guardada.');
      data.reviews[week]=updated;
    });
    await ctx.refresh();
    ctx.flash('Revisión guardada. Puedes aplicar los cambios que elijas en Plan.');
  });
}

function rewardPrompt(topic) {
  return 'He terminado una práctica y quiero una recompensa de unos 10 minutos sobre ' + topic + '. Busca una propuesta poco conocida con fuentes verificables y enlaces reales. Separa hechos comprobados, incertidumbre, hipótesis y ficción o tradición cultural. En temas de salud distingue calidad de evidencia y evita promesas. Para libros indica autor, título, edición en español y acceso legal; si no lo confirmas, dilo. Recomienda una sola cosa, explica por qué podría interesarme y sugiere un siguiente paso breve. No abras nuevas cadenas de recomendaciones.';
}
export function canEarnReward(record) {
  if (!record) return false;
  if (['full', 'minimum'].includes(record.status)) return true;
  if (record.status !== 'returned') return false;
  if (typeof record.practicedOnReturn === 'boolean') return record.practicedOnReturn;
  return practicedReturns.has(record.note?.split(' · ')[0]);
}

export function supportsSavedReward(record) {
  return canEarnReward(record) || (Array.isArray(record?.edits) && record.edits.some(edit=>canEarnReward(edit.before)));
}

// Las propuestas antiguas guardadas siguen disponibles. El plan diario otorga
// su recompensa al cerrar, incluso si se practica antes de la fecha inicial.
function usesDailyReward(data, record) {
  return dailyEnabled(data) && (record?.habitId === optionalPractice.id || record?.day >= data.settings.startDate);
}

async function saveReward(ctx, key) {
  await ctx.save(data => {
    if (data.rewards[key]) return;
    const record = data.records[key];
    if (usesDailyReward(data, record)) throw new Error('El nuevo plan entrega una sola recompensa desde el cierre diario.');
    if (!canEarnReward(record)) throw new Error('Confirma lo practicado antes de guardar una propuesta.');
    const latest = Object.values(data.rewards).sort((a,b) => b.createdAt - a.createdAt)[0];
    const topics=guideFor(data.settings).rewardTopics;
    const topic = topics[(topics.indexOf(latest?.topic) + 1) % topics.length];
    data.rewards[key] = { day: record.day, habitId: record.habitId, topic, prompt: rewardPrompt(topic), createdAt: Math.max(Date.now(), (latest?.createdAt || 0) + 1), usedDay: null };
  });
  await ctx.refresh();
  ctx.flash('Propuesta guardada.');
}
function viewPrompt(ctx, reward) {
  const dialog = openDialog(ctx, 'Tu exploración de 10 minutos', '<p class="pd-sub">' + esc(reward.topic) + '</p><label class="field"><span>Prompt para tu IA</span><textarea rows="7" readonly>' + esc(reward.prompt) + '</textarea></label><button class="btn primary" data-copy>' + icon('copy', 16) + ' Copiar prompt</button>');
  observed(dialog.querySelector('[data-copy]'), 'click', async () => {
    const area = dialog.querySelector('textarea');
    try {
      await navigator.clipboard.writeText(area.value);
      ctx.flash('Prompt copiado.');
    } catch {
      area.focus(); area.select(); ctx.flash('El texto está seleccionado. Usa Copiar en el menú del dispositivo.');
    }
  }, ctx);
}
function startExploration(ctx, key) {
  const dialog = openDialog(ctx, 'Exploración del día', '<p>Reserva unos 10 minutos después de tus bloques. Las demás propuestas quedan guardadas.</p><div class="row"><button class="btn primary" data-show>Ya terminé mis bloques</button><button class="btn quiet" data-back>Dejar para después</button></div>');
  dialog.querySelector('[data-back]').onclick = () => dialog.close();
  observed(dialog.querySelector('[data-show]'), 'click', async () => {
    await ctx.save(data => {
      const reward = data.rewards[key];
      if (!reward || (reward.usedDay && reward.usedDay !== ctx.day)) throw new Error('Esta exploración ya se utilizó.');
      if (Object.values(data.daily?.days||{}).some(d=>d.reward?.usedDay===ctx.day))throw new Error('Ya elegiste la exploración de hoy.');
      if (Object.entries(data.rewards).some(([k, r]) => k !== key && r.usedDay === ctx.day)) throw new Error('Ya elegiste la exploración de hoy.');
      reward.usedDay = ctx.day;
    });
    dialog.close();
    await ctx.refresh();
    viewPrompt(ctx, ctx.data.rewards[key]);
  }, ctx);
}
export function renderRewards(ctx) {

  const rewards = Object.entries(ctx.data.rewards).sort((a,b) => b[1].createdAt - a[1].createdAt);
  const eligible = Object.entries(ctx.data.records).filter(([k, r]) => canEarnReward(r) && !ctx.data.rewards[k] && !usesDailyReward(ctx.data, r)).sort((a,b) => b[1].updatedAt - a[1].updatedAt);
  const usedToday = rewards.some(([,r]) => r.usedDay === ctx.day)||Object.values(ctx.data.daily?.days||{}).some(d=>d.reward?.usedDay===ctx.day);
  const queue = rewards.filter(([,r]) => !r.usedDay || r.usedDay === ctx.day);
  const archived = rewards.filter(([,r]) => r.usedDay && r.usedDay !== ctx.day);
  const label = (r) => ctx.data.records[keyFor(r.day,r.habitId)]?.name ?? r.habitId;
  const saved = queue.map(([k,r]) => `<div class="reward-row">
    <span class="agenda-icon">${icon('bookmark', 18)}</span>
    <div><strong>${esc(r.topic)}</strong><small>${esc(label(r))} · ${dayLabel(r.day)}</small></div>
    ${r.usedDay === ctx.day ? `<button class="btn quiet" data-view="${esc(k)}">Ver prompt de hoy</button>` :
      usedToday ? '<em>Para después</em>' : `<button class="btn quiet" data-explore="${esc(k)}">Elegir para hoy</button>`}
  </div>`).join('');
  const offers = eligible.map(([k,r]) => `<div class="reward-row">
    <span class="agenda-icon">${activityIcon(r,18)}</span>
    <div><strong>${esc(r.name)}</strong><small>${dayLabel(r.day)} · ${labels[r.status]}</small></div>
    <button class="btn quiet" data-generate="${esc(k)}">Guardar propuesta</button>
  </div>`).join('');
  ctx.root.innerHTML = `<header class="page-head">
      <h1>Recompensas</h1><p class="day-date">${esc(ctx.dateLabel)}</p>
    </header>
    ${dailyRewardCards(ctx.data,ctx.day,usedToday)}
    ${saved ? `<section class="card reward-card"><h2>Propuestas guardadas</h2>${saved}</section>` : ''}
    ${offers ? `<section class="card reward-card"><h2>Prácticas con recompensa disponible</h2>${offers}</section>` : ''}
    ${archived.length ? `<details class="card reward-card">
      <summary>Exploraciones anteriores (${archived.length})</summary>
      ${archived.map(([k,r]) => `<div class="reward-row"><div><strong>${esc(r.topic)}</strong>
        <small>${dayLabel(r.usedDay)}</small></div><button class="btn quiet" data-view="${esc(k)}">Ver prompt</button></div>`).join('')}
    </details>` : ''}`;
  ctx.root.querySelectorAll('[data-daily-view]').forEach(b => observed(b,'click',() =>
    viewPrompt(ctx, Daily.getDay(ctx.data,b.dataset.dailyView).reward), ctx));
  ctx.root.querySelectorAll('[data-daily-poetry]').forEach(b => observed(b,'click',() =>
    dailyPoetryDialog(ctx,b.dataset.dailyPoetry),ctx));
  ctx.root.querySelectorAll('[data-daily-use]').forEach(b => observed(b,'click',async () => {
    if (b.disabled) return;
    b.disabled = true;
    try {
      const day = b.dataset.dailyUse;
      await ctx.save(data => Daily.markDailyRewardUsed(data,day,ctx.day));
      await ctx.refresh();
      if (ctx.root.querySelector('[data-reward-state]')) viewPrompt(ctx,Daily.getDay(ctx.data,day).reward);
    } finally {
      b.disabled = false;
    }
  },ctx));
  ctx.root.querySelectorAll('[data-generate]').forEach(b => observed(b, 'click', () => saveReward(ctx, b.dataset.generate), ctx));
  ctx.root.querySelectorAll('[data-explore]').forEach(b => observed(b, 'click', () => startExploration(ctx, b.dataset.explore), ctx));
  ctx.root.querySelectorAll('[data-view]').forEach(b => observed(b, 'click', () => viewPrompt(ctx, ctx.data.rewards[b.dataset.view]), ctx));
}

const textValue = (s, max = 1200) => typeof s === 'string' && s.length <= max;
const numValue = (n, max = Number.MAX_SAFE_INTEGER) => Number.isFinite(n) && n >= 0 && n <= max;
const uint = (n, max = Number.MAX_SAFE_INTEGER) => numValue(n, max) && Number.isSafeInteger(n);
const dict = o => o !== null && typeof o === 'object' && !Array.isArray(o);
const validDate = d => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d + 'T12:00:00Z')) && new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) === d;
const validId = id => typeof id === 'string' && id.length > 0 && id.length <= 128 && !id.includes('|');
const validKind = k => typeof k === 'string' && Object.hasOwn(meta, k);
function validSession(s) {
  if (s === null) return true;
  return dict(s) && validId(s.id) && validDate(s.day) && validId(s.habitId) && textValue(s.name, 200) && validKind(s.kind) && textValue(s.minimum) &&
    ['full','minimum'].includes(s.mode) && numValue(s.targetMinutes, 1440) && (s.targetMinutes > 0 || s.mode === 'minimum') &&
    numValue(s.elapsedMs, s.targetMinutes === 0 ? Number.MAX_SAFE_INTEGER : s.targetMinutes * 60000) &&
    (s.startedAt === null || uint(s.startedAt)) && uint(s.returns) && textValue(s.later, 600) && typeof s.finishing === 'boolean' && (!s.finishing || s.startedAt === null);
}
function validRecord(r) {
  if (!validRecordValue(r)) return false;
  if (r.edits === undefined) return true;
  return Array.isArray(r.edits) && r.edits.every(e => dict(e) && uint(e.at, 8640000000000000) && dict(e.before) &&
    e.before.edits === undefined && e.before.day === r.day && e.before.habitId === r.habitId &&
    e.before.kind === r.kind && validRecordValue(e.before));
}
function validRecordValue(r) {
  if (!dict(r) || !validDate(r.day) || !validId(r.habitId) || !validKind(r.kind) || !Object.hasOwn(labels, r.status) || !textValue(r.name, 200)) return false;
  if (!validMovement(r) || !validPoetryRecord(r)) return false;
  if (r.practicedOnReturn !== undefined && (r.status !== 'returned' || typeof r.practicedOnReturn !== 'boolean')) return false;
  if (![r.minutes, r.listenMinutes, r.speakMinutes].every(n => numValue(n, 1440)) || r.speakMinutes > r.minutes || r.listenMinutes > r.minutes) return false;
  if (!uint(r.pages, 1000000) || !uint(r.returns) || !uint(r.updatedAt)) return false;
  if (![r.book,r.idea1,r.idea2,r.practice,r.discomfort,r.note,r.reason,r.later].every(s => textValue(s))) return false;
  if (r.pageStart === null || r.pageEnd === null) return r.pageStart === null && r.pageEnd === null && r.pages === 0;
  return uint(r.pageStart, 1000000) && r.pageStart >= 1 && uint(r.pageEnd, 1000000) && r.pageEnd >= r.pageStart && r.pages === r.pageEnd - r.pageStart + 1;
}
export function validatePracticeData(data) {
  if (!dict(data) || !dict(data.records) || !dict(data.rewards) || !dict(data.reviews) || !validSession(data.session)) return false;
  if (data.session && data.records[keyFor(data.session.day, data.session.habitId)]) return false;
  for (const [key, r] of Object.entries(data.records)) if (!validRecord(r) || key !== keyFor(r.day,r.habitId)) return false;
  if (!validPoetryDays(data.records)) return false;
  const used = new Set();
  for (const [key, r] of Object.entries(data.rewards)) {
    if (!dict(r) || !validDate(r.day) || !validId(r.habitId) || key !== keyFor(r.day,r.habitId) || !supportsSavedReward(data.records[key])) return false;
    if (!textValue(r.topic,200) || !textValue(r.prompt, 4000) || !uint(r.createdAt)) return false;
    if (r.usedDay !== null) {
      if (!validDate(r.usedDay) || used.has(r.usedDay)) return false;
      used.add(r.usedDay);
    }
  }
  return Object.entries(data.reviews).every(([d, r]) => validDate(d) && dict(r) && r.day === d && ['mantener','reducir','ajustar'].includes(r.decision) && textValue(r.note,600) && uint(r.dateSaved));
}

// Daily decisions are explicit. Practice timers and audio never call answerDay.
const dailyEnabled = data => Daily.hasDailyPlan(data.settings);
const dailyStatuses={open:'Sin cierre',complete:'Día completo','recovery-pending':'Poesía pendiente',recovered:'Día recuperado',adapted:'Día adaptado',empty:'Sin actividades evaluables'};
const dailyAnswerLabel=a=>!a||a.status==='pending'?'Pendiente':a.status==='yes'?(a.mode==='minimum'?'Sí · mínimo':'Sí'):a.status==='rest'?'Descanso necesario':a.minimumAlternative?'No · mínimo alternativo':'No';
function dailyPeriod(row){return {morning:'Mañana',afternoon:'Tarde',night:'Noche'}[row.period]||row.period||'Mi día';}
function dailyTime(row){return row.cue || (row.start?(row.start+(row.end?'–'+row.end:'')):'Horario por configurar');}
function dayEvaluation(day){return day.evaluation||{scheduled:day.snapshot.filter(x=>x.scheduled).length,yes:0,no:0,pending:0,rest:0,missing:[]};}
function dailyProgressHTML(data, day) {
  const e = Daily.getDay(data, day).evaluation;
  const summary = Daily.summary(data, day);
  const percent = (n,total) => new Intl.NumberFormat(language, {maximumFractionDigits: 2}).format(total ? 100 * n / total : 0);
  return `<section class="card daily-progress" data-today-progress>
    <div class="section-title">
      <h2>Hoy: ${e.yes} de ${e.scheduled} actividades cumplidas</h2>
      <span>${percent(e.yes,e.scheduled)} %</span>
    </div>
    <progress max="${e.scheduled || 1}" value="${e.yes}" aria-label="Actividades cumplidas hoy"></progress>
    <div class="daily-counts">
      <span>Sí · <b>${e.yes}</b></span>
      <span>No · <b>${e.no}</b></span>
      <span>Pendientes · <b>${e.pending}</b></span>
      ${e.rest ? `<span>Descanso necesario · <b>${e.rest}</b></span>` : ''}
    </div>
    <p class="field-hint">Cada Sí suma una actividad de la lista prevista para hoy.</p>
  </section>
  ${!summary.total ? '' : `<section class="card daily-progress" data-challenge-progress>
    <div class="section-title">
      <h2>Mi reto: ${summary.complete} de ${summary.total} días completos</h2>
      <span>${percent(summary.complete,summary.total)} %</span>
    </div>
    <progress max="${summary.total}" value="${summary.complete}" aria-label="Días completos de mi reto"></progress>
    <p class="field-hint">${esc(dayLabel(summary.startDate))} – ${esc(dayLabel(summary.endDate))} · Solo suman los días cerrados con todas las respuestas en Sí.</p>
    <div class="daily-counts">
      <span>Recuperados · <b>${summary.recovered}</b></span>
      <span>Adaptados · <b>${summary.adapted}</b></span>
    </div>
    <p class="field-hint">Un día recuperado incluye una poesía de retorno tras un No. Un día adaptado incluye descanso necesario y el resto en Sí. Ambos conservan su recompensa y se cuentan aparte.</p>
  </section>`}`;
}
function dailyGoalsHTML(settings) {
  const items = guideFor(settings).goals.map(([name, note]) =>
    `<li><strong>${esc(name)}</strong><span>${esc(note)}</span></li>`
  ).join('');
  return `<details class="card daily-goals"><summary>Mis objetivos a largo plazo</summary><ul>${items}</ul></details>`;
}

function dailyChoice(row, answer, disabled) {
  const id = esc(row.id);
  const label = esc([row.name, dailyPeriod(row), dailyTime(row)].join(' · '));
  const choice = (status, text) => `
    <label>
      <input type="radio" name="answer-${id}" data-id="${id}" data-daily-answer="${status}" value="${status}"
        ${answer?.status === status ? 'checked' : ''} ${disabled ? 'disabled' : ''}>
      <span>${text}</span>
    </label>`;
  return `<div class="daily-choice" role="radiogroup" aria-label="${label}">
    ${choice('yes', 'Sí')}${choice('no', 'No')}
  </div>`;
}

function dailyRowHTML(row, answer, disabled, practice) {
  const id = esc(row.id);
  const label = dailyAnswerLabel(answer);
  const answered = answer && answer.status !== 'pending';
  const exception = answer?.status === 'rest' || answer?.minimumAlternative;
  const detail = exception ? label : row.plannedMode === 'minimum' ? 'Mínimo previsto' : '';
  const timer = practice && ['reading', 'english'].includes(row.kind) &&
    !practice.records[keyFor(practice.day, row.id)];
  return `<article class="daily-row" data-daily-row="${id}">
    <div class="daily-row-head">
      <h4>
        <button type="button" data-daily-details aria-expanded="false" aria-controls="daily-detail-${id}">
          <span class="agenda-icon ai-${esc(row.kind)}">${activityIcon(row, 18)}</span>
          <span class="daily-title">${esc(row.name)}
            <small>${esc(dailyTime(row))}${row.sharedBlock ? ' · Bloque compartido' : ''}</small>
            ${detail ? `<small class="daily-exception">${esc(detail)}</small>` : ''}
          </span>
          ${icon('chevron-right', 16)}
        </button>
      </h4>
      ${dailyChoice(row, answer, disabled)}
    </div>
    <div class="daily-detail" id="daily-detail-${id}" hidden>
      <p class="daily-criterion">${esc(row.criterion || row.target || row.minimum)}</p>
      ${row.minimum && row.minimum !== row.criterion ? `<p class="field-hint">Mínimo · ${esc(row.minimum)}</p>` : ''}
      ${row.sets ? `<p>${esc(row.sets)} series${row.repetitions ? ' de ' + esc(row.repetitions) + ' repeticiones' : ''}</p>` : ''}
      ${row.sharedBlock ? '<p>Este horario se comparte con otras actividades del mismo bloque.</p>' : ''}
      <p><strong data-daily-status>${esc(label)}</strong>${answer?.note ? ' · ' + esc(answer.note) : ''}</p>
      ${timer ? `<div class="row">
        <button type="button" class="btn" data-daily-practice>${icon('play', 16)} Practicar con temporizador</button>
        <button type="button" class="btn quiet" data-daily-minimum>Practicar mínimo</button>
      </div><p class="field-hint">Al terminar, marca tu respuesta en la lista.</p>` : ''}
      ${disabled ? '' : `<div class="row">
        <button type="button" class="btn quiet" data-daily-correct="${id}">Corregir respuesta</button>
        ${answered ? '<button type="button" class="btn quiet" data-daily-clear>Dejar pendiente</button>' : ''}
      </div>`}
    </div>
  </article>`;
}

function dailyRowsHTML(day, disabled = false, practice = null) {
  const sections = new Map([['morning', []], ['afternoon', []], ['night', []]]);
  const off = [];
  for (const row of day.snapshot) {
    if (!row.scheduled) {
      off.push(row);
      continue;
    }
    if (!sections.has(row.period)) sections.set(row.period, []);
    sections.get(row.period).push(row);
  }
  const groups = [];
  for (const [period, rows] of sections) {
    if (!rows.length) continue;
    const glyph = {morning: 'sun', afternoon: 'clock', night: 'moon'}[period];
    groups.push(`<section class="daily-group">
      <h3 class="daily-period">${icon(glyph, 18)} ${esc(dailyPeriod(rows[0]))}</h3>
      ${rows.map(row => dailyRowHTML(row, day.answers[row.id], disabled, practice)).join('')}
    </section>`);
  }
  if (!groups.length) groups.push('<p class="muted">Hoy no hay actividades programadas.</p>');
  if (off.length) {
    const title = off.every(row => row.physical) ? 'Descanso físico programado' : 'Fuera de la agenda de hoy';
    groups.push(`<details class="daily-rest">
      <summary>${title} (${off.length})</summary>
      <ul>${off.map(row => `<li>${esc(dailyPeriod(row))} · ${esc(row.name)}</li>`).join('')}</ul>
      <p class="field-hint">Estas actividades quedan fuera del cálculo de cumplimiento.</p>
    </details>`);
  }
  return groups.join('');
}

function showDailyDetail(article, open) {
  article.querySelector('[data-daily-details]').setAttribute('aria-expanded', String(open));
  article.querySelector('.daily-detail').hidden = !open;
}

// La actualización reemplaza la lista. Conserva la posición y el foco del control usado.
async function refreshDailyRows(ctx, root, day, id, status) {
  const history = root.classList.contains('daily-history-dialog');
  const fromResult = history && root.dataset.origin === 'today';
  // Respetar una navegación que haya terminado durante la escritura.
  if (history ? !root.open : !root.querySelector('[data-day-form]')) return;
  const expanded = new Set([...root.querySelectorAll('[data-daily-details][aria-expanded="true"]')]
    .map(button => button.closest('[data-daily-row]').dataset.dailyRow));
  const scrollTop = root.scrollTop;
  await ctx.refresh();
  let list = ctx.root;
  if (history && !fromResult && ctx.root.querySelector('.daily-history')) {
    ctx.root.querySelector('.daily-history').open = true;
    list = openDailyHistory(ctx, day);
    list.scrollTop = scrollTop;
  } else if (ctx.day !== day) {
    return;
  } else if (ctx.root.querySelector('[data-day-result]')) {
    focusDayResult(ctx);
    return;
  }
  for (const article of list.querySelectorAll('[data-daily-row]')) {
    if (expanded.has(article.dataset.dailyRow)) showDailyDetail(article, true);
    if (article.dataset.dailyRow !== id) continue;
    const selected = status === 'yes' || status === 'no';
    const target = article.querySelector(selected ? 'input:checked' : '[data-daily-details]');
    target?.focus({preventScroll:true});
    if (fromResult) article.scrollIntoView({block:'center'});
  }
  return list;
}

// Los cambios de otras actividades son compatibles. Si cambió esta fila en
// otra ventana, no sobrescribimos una respuesta o su nota con la vista anterior.
function checkDailyRow(data, day, row, expected) {
  const current = Daily.getDay(data, day);
  const live = current.snapshot.find(item => item.id === row.id);
  if (JSON.stringify(live) !== JSON.stringify(row) ||
      JSON.stringify(current.answers[row.id]) !== JSON.stringify(expected)) {
    throw new Error('La actividad cambió en otra pestaña. Revisa la respuesta actual antes de volver a marcarla.');
  }
}

async function saveDailyAnswer(ctx, root, day, row, status, entry) {
  try {
    await ctx.save(data => {
      const expected = entry.answers[row.id];
      checkDailyRow(data, day, row, expected);
      const latest = Daily.answerDay(data, day, row.id, status, {note: expected?.note || ''});
      // También admite dos toques seguidos de la misma pestaña antes de repintar.
      entry.answers[row.id] = latest.answers[row.id];
    });
  } catch (error) {
    const previous = Daily.getDay(ctx.data, day).answers[row.id];
    for (const radio of root.querySelectorAll('[data-daily-answer]')) {
      if (radio.dataset.id === row.id) radio.checked = radio.value === previous?.status;
    }
    throw error;
  }
  await refreshDailyRows(ctx, root, day, row.id, status);
}

function correctDailyAnswer(ctx, root, day, row) {
  const answer = Daily.getDay(ctx.data, day).answers[row.id];
  const value = answer?.minimumAlternative ? 'alternative' : answer?.status || 'pending';
  const choices = [
    ['pending', 'Pendiente'],
    ['yes', row.plannedMode === 'minimum' ? 'Sí · mínimo previsto' : 'Sí · meta prevista'],
    ['no', 'No'],
    ['rest', 'Descanso necesario']
  ];
  if (row.plannedMode !== 'minimum') choices.push(['alternative', 'Mínimo como alternativa']);
  const dialog = openDialog(ctx, 'Corregir · ' + row.name, `
    <p class="pd-sub">${esc(dayLabel(day))} · ${esc(row.criterion || row.target || row.minimum)}</p>
    <form class="form-stack">
      <label class="field">Respuesta<select name="response">
        ${choices.map(([id, text]) => option(id, text, id === value)).join('')}
      </select></label>
      ${textarea('Nota o motivo de la corrección', 'note', answer?.note || '')}
      <p class="field-hint">El mínimo solo cuenta como Sí si ya era la meta prevista.</p>
      <button type="submit" class="btn primary">Guardar corrección</button>
    </form>`);
  bindSubmit(ctx, dialog, async form => {
    const selected = form.get('response');
    const status = selected === 'alternative' ? 'no' : selected;
    const mode = selected === 'alternative' ? 'minimum' : row.plannedMode;
    await ctx.save(data => {
      checkDailyRow(data, day, row, answer);
      Daily.answerDay(data, day, row.id, status, {mode, note: getText(form, 'note')});
    });
    dialog.close();
    await refreshDailyRows(ctx, root, day, row.id, status);
    ctx.flash(status === 'pending' ? 'Actividad pendiente. Cuando respondas, vuelve a cerrar el día.' : 'Corrección guardada.');
  });
}
function dailyPoetryDialog(ctx,day){
  const initial=Daily.getDay(ctx.data,day),p=initial.poetry;
  if(!p || initial.status !== 'recovery-pending' || ctx.root.querySelector('dialog[data-poetry-dialog][open]'))return;
  const dialog=openDialog(ctx,'Poesía para recuperar el día',''),poem=p.poem;
  dialog.dataset.poetryDialog = '';
  const voice=Object.values(ctx.data.voices).find(v=>v.hash===poem.audioHash);
  const content=document.createElement('div');dialog.append(content);
  content.innerHTML='<p class="pd-sub">'+esc(dayLabel(day))+' · Un solo reto para este día.</p>'+poemReadingHTML(poem)+'<ol><li>Lee el significado y el vocabulario.</li><li>Lee en voz alta con calma. Como mínimo, elige una línea o estrofa.</li><li>Repite una vez y conserva una idea con tus palabras.</li></ol>'+(voice?'<button type="button" class="btn quiet" data-daily-audio>Escuchar mi audio</button><div data-daily-player></div>':'<p class="field-hint">El audio es opcional. Puedes leer sin él.</p>')+'<form class="form-stack"><label class="field">Duración propuesta (min)<select name="target">'+[2,3].map(n=>option(n,String(n),n===p.targetMinutes)).join('')+'</select></label><label><input type="checkbox" name="oneLine"'+(p.oneLine?' checked':'')+'> Hice un fragmento o una estrofa</label>'+field('Minutos reales de lectura','actual','type="number" min="0.01" max="1440" step="any" required')+textarea('Idea o nota de esta lectura','note',p.note||'')+'<button type="submit" class="btn primary">Poesía realizada</button></form><button type="button" class="btn quiet" data-daily-pause>Pausar reto</button><p class="field-hint">La lectura no cambia las respuestas No ni inventa actividades realizadas.</p>';
  let audioTools;
  if(voice)observed(content.querySelector('[data-daily-audio]'),'click',async()=>{audioTools=await import('./voices.js');if(dialog.open)await audioTools.listenTo(ctx,voice,content.querySelector('[data-daily-player]'));},ctx);
  dialog.addEventListener('close',()=>audioTools?.stopAudio(),{once:true});
  const update = (data, form) => {
    const live = Daily.getDay(data, day);
    if (live.status !== 'recovery-pending' || JSON.stringify(live.poetry) !== JSON.stringify(p))
      throw new Error('La poesía o el cierre cambió en otra ventana. Conserva tus notas y revisa el día.');
    Daily.updateDailyPoetry(data, day, {
      targetMinutes: Number(form.get('target')), oneLine: form.has('oneLine'), note: getText(form,'note')
    });
  };
  observed(content.querySelector('[data-daily-pause]'),'click', async () => {
    const form = new FormData(content.querySelector('form'));
    await ctx.save(data => {
      update(data, form);
      Daily.pauseDailyPoetry(data, day);
    });
    dialog.close();
    await ctx.refresh();
    focusDayResult(ctx);
    ctx.flash('Poesía pausada. Puedes retomarla desde Hoy o Recompensas.');
  }, ctx);
  bindSubmit(ctx, content, async form => {
    await ctx.save(data => {
      update(data, form);
      Daily.completeDailyPoetry(data, day, {minutes: Number(form.get('actual'))});
    });
    dialog.close();
    await ctx.refresh();
    focusDayResult(ctx);
    if (!ctx.root.querySelector('[data-day-result]')) ctx.flash('Día recuperado. Tu recompensa está disponible y los No se conservan.');
  });
}
const resultTitles = {
  complete: 'Día completo',
  'recovery-pending': 'Poesía pendiente',
  recovered: 'Día recuperado',
  adapted: 'Día adaptado'
};

function hasDayResult(entry) {
  return entry.closedAt != null && Object.hasOwn(resultTitles, entry.status) &&
    entry.evaluation.scheduled > 0;
}

function resultAction(entry) {
  if (!hasDayResult(entry)) return '';
  if (entry.status === 'recovery-pending') {
    const label = entry.poetry?.state === 'paused' ? 'Retomar poesía' : 'Leer poesía';
    return `<button type="button" class="btn primary" data-daily-poetry>${icon('book',17)} ${label}</button>`;
  }
  return entry.reward?.eligible ?
    `<button type="button" class="btn primary" data-daily-reward>${icon('sparkles',17)} Ver recompensa</button>` : '';
}

function resultMeter(title, count, total, unit, kind) {
  const pct = new Intl.NumberFormat(language, {maximumFractionDigits:2}).format(100 * count / total);
  const label = count + ' de ' + total + ' ' + unit;
  return `<section class="result-meter" data-meter="${kind}">
    <h3>${title}</h3>
    <div><span>${label}</span><strong>${pct} %</strong></div>
    <progress aria-label="${title}" aria-valuetext="${label} · ${pct} %" value="${count}" max="${total}"></progress>
  </section>`;
}

function resultAnswers(entry) {
  const counts = entry.evaluation;
  const groups = [['yes', 'Sí'], ['no', 'No'], ['rest', 'Descanso necesario']];
  return `<details class="result-answers">
    <summary><span>${groups.filter(([key])=>key!=='rest'||counts.rest).map(([key, label])=>
      `<span class="answer-total" data-answer-total="${key}">${label} <b>${counts[key]}</b></span>`
    ).join('')}</span><span class="breakdown">Ver actividades ${icon('chevron-right',15)}</span></summary>
    ${groups.filter(([key])=>counts[key]).map(([key,label])=>
      `<section><h3>${label}</h3><ul>${entry.snapshot
        .filter(row=>row.scheduled && entry.answers[row.id]?.status===key)
        .map(row=>`<li>${esc(row.name)} <small>· ${esc(dailyPeriod(row))}</small></li>`).join('')}</ul></section>`
    ).join('')}
  </details>`;
}

function resultHTML(ctx, entry) {
  const counts = entry.evaluation;
  const challenge = Daily.summary(ctx.data, ctx.day);
  const glyph = {complete:'check', 'recovery-pending':'book', recovered:'sparkles', adapted:'leaf'}[entry.status];
  const message = {
    complete: 'Cumpliste todas las actividades previstas.',
    'recovery-pending': 'Lee una poesía breve para recibir tu recompensa. Tus respuestas se conservan.',
    recovered: 'Completaste la poesía y recibiste tu recompensa. Se conservan tus respuestas No.',
    adapted: 'Tu día incluye descanso necesario y tiene recompensa.'
  }[entry.status];
  return `<section class="card day-result" data-day-result="${entry.status}" aria-labelledby="result-title" tabindex="-1">
    <header class="result-head">
      <span class="result-symbol">${icon(glyph, 24)}</span>
      <div>
        <p class="eyebrow">Cierre del <time datetime="${esc(entry.day)}">${esc(dayLabel(entry.day))}</time></p>
        <h2 id="result-title">${resultTitles[entry.status]}</h2>
      </div>
    </header>
    <p class="result-note">${message}</p>
    ${resultAnswers(entry)}
    <div class="result-meters">
      ${resultMeter('Cumplimiento de este día', counts.yes, counts.scheduled, 'actividades en Sí', 'day')}
      ${challenge.total ? resultMeter('Avance de mi reto', challenge.complete, challenge.total, 'días completos', 'challenge') : ''}
    </div>
    ${challenge.total ? `<p class="result-caption">Solo cuentan los días cerrados con todo en Sí.
      <span>Recuperados · <b>${challenge.recovered}</b></span>
      <span>Adaptados · <b>${challenge.adapted}</b></span></p>` : ''}
    <div class="row result-actions">
      ${resultAction(entry)}
      <button type="button" class="btn" data-correct-day>Ver o corregir este día</button>
    </div>
  </section>`;
}

function focusDayResult(ctx) {
  const result = ctx.root.querySelector('[data-day-result]');
  if (!result) return;
  result.focus({preventScroll:true});
  window.scrollTo(0,0);
}

function emptyDayHTML() {
  return '<section class="card empty-day"><h2>Sin actividades evaluables</h2><p>Esta fecha queda sin cierre y no suma un día completo al reto.</p></section>';
}

function dailyCloseHTML(day, disabled, history = false) {
  const counts = dayEvaluation(day);
  if (!counts.scheduled) return emptyDayHTML();
  const closed = hasDayResult(day);
  const missing = day.snapshot.filter(row => counts.missing.includes(row.id));
  const percent = counts.scheduled ? counts.yes * 100 / counts.scheduled : 0;
  const percentText = new Intl.NumberFormat(language, {maximumFractionDigits: 2}).format(percent);
  const title = history ? 'Cumplimiento del día' : 'Cumplimiento de hoy';
  return `<section class="card daily-close">
    <div class="section-title"><h2>${title}</h2><strong data-daily-percent>${percentText} %</strong></div>
    <progress aria-label="${title}" max="${counts.scheduled || 1}" value="${counts.yes}"></progress>
    <p class="daily-summary" data-daily-summary>
      <strong>${counts.yes} / ${counts.scheduled} en Sí</strong> · ${counts.no} No · ${counts.pending} ${counts.pending === 1 ? 'pendiente' : 'pendientes'} · ${counts.rest} ${counts.rest === 1 ? 'descanso necesario' : 'descansos necesarios'}
    </p>
    <p class="daily-result"><strong>${esc(dailyStatuses[day.status] || day.status)}</strong></p>
    ${missing.length ? `<details class="daily-missing">
      <summary>${missing.length === 1 ? 'Falta 1 respuesta' : 'Faltan ' + missing.length + ' respuestas'}</summary>
      <ul>${missing.map(row => `<li>${esc(dailyPeriod(row))} · ${esc(row.name)}</li>`).join('')}</ul>
    </details>` : ''}
    <div class="row">
      ${closed ? resultAction(day) : `<button type="button" class="btn primary" data-daily-close ${disabled ? 'disabled' : ''}>Cerrar mi día</button>`}
    </div>
    <p class="field-hint">${closed ? 'Si dejas una actividad pendiente, tendrás que volver a cerrar el día.' : 'Confirma al terminar la noche. Cada fecha puede recibir una sola recompensa.'}</p>
  </section>`;
}

function bindDailyRows(ctx, root, day, entry) {
  for (const article of root.querySelectorAll('[data-daily-row]')) {
    const row = entry.snapshot.find(item => item.id === article.dataset.dailyRow);
    const button = article.querySelector('[data-daily-details]');
    button.onclick = () => showDailyDetail(article, button.getAttribute('aria-expanded') !== 'true');
    for (const radio of article.querySelectorAll('[data-daily-answer]')) {
      observed(radio, 'change', () => saveDailyAnswer(ctx, root, day, row, radio.value, entry), ctx);
    }
    observed(article.querySelector('[data-daily-clear]'), 'click', () => saveDailyAnswer(ctx, root, day, row, 'pending', entry), ctx);
    observed(article.querySelector('[data-daily-correct]'), 'click', () => correctDailyAnswer(ctx, root, day, row), ctx);
    observed(article.querySelector('[data-daily-practice]'), 'click', () => start(ctx, row, 'full'), ctx);
    observed(article.querySelector('[data-daily-minimum]'), 'click', () => start(ctx, row, 'minimum'), ctx);
  }
  const close = root.querySelector('[data-daily-close]');
  observed(close, 'click', async () => {
    if (close.dataset.busy) return;
    close.dataset.busy = '1';
    close.disabled = true;
    try {
      const state = await ctx.save(data => Daily.closeDay(data, day));
      if (!close.isConnected) return;
      const saved = Daily.getDay(state, day);
      const refreshed = await refreshDailyRows(ctx, root, day);
      if (saved.evaluation.pending && refreshed) {
        const missing = refreshed.querySelector('.daily-close .daily-missing');
        if (missing) {
          missing.open = true;
          missing.querySelector('summary').focus();
          missing.scrollIntoView({block:'nearest'});
        }
      } else if (refreshed?.classList.contains('daily-history-dialog')) {
        refreshed.querySelector('.daily-close')?.scrollIntoView({block:'nearest'});
      }
    } finally {
      delete close.dataset.busy;
      close.disabled = false;
    }
  }, ctx);
  observed(root.querySelector('[data-daily-poetry]'), 'click', () => dailyPoetryDialog(ctx, day), ctx);
  observed(root.querySelector('[data-daily-reward]'), 'click', () => viewPrompt(ctx, Daily.getDay(ctx.data, day).reward), ctx);
}

function renderDailyToday(ctx) {
  const {settings, records} = ctx.data;
  const preview = ctx.day < settings.startDate;
  const day = preview ? settings.startDate : ctx.day;
  const entry = Daily.getDay(ctx.data, day);
  const closed = !preview && hasDayResult(entry);
  const scheduled = entry.evaluation.scheduled > 0;
  const next = !closed && entry.snapshot.find(row => row.scheduled && entry.evaluation.missing.includes(row.id));
  const tipIndex = Math.floor(Date.parse(ctx.day + 'T12:00:00Z') / 86400000);
  const tip = settings.tips[tipIndex % settings.tips.length];
  const practice = preview || ctx.data.session ? null : {day, records};
  const start = Daily.routineStart(settings, day);
  const info = (preview ? `<p class="before-plan">Vista previa del ${esc(dayLabel(day))}. Podrás responder a partir de esa fecha.</p>` : '') +
    (start ? `<p class="field-hint routine-start">Inicio previsto · ${esc(start)}</p>` : '');
  ctx.root.innerHTML = `
    ${todayHeader(ctx, closed ? '' : info)}
    ${closed ? resultHTML(ctx, entry) : !scheduled ? emptyDayHTML() : `<div data-day-form>
      <section class="card daily-list" aria-label="Lista del día">${dailyRowsHTML(entry, preview, practice)}</section>
      ${dailyCloseHTML(entry, preview)}
    </div>`}
    ${optionalPracticeHTML(ctx)}
    ${next ? `<article class="next-practice daily-next">
      <div class="next-kicker"><i></i> SIGUIENTE ACCIÓN</div>
      <h2>${esc(next.name)}</h2>
      <p>${esc(dailyTime(next))} · ${esc(next.criterion || next.target || next.minimum)}</p>
    </article>` : ''}
    ${next?.kind === 'movement' ? warmupResource(settings) : ''}
    ${!closed && scheduled ? dailyPreparationsHTML(settings, day) : ''}
    ${dailyGoalsHTML(settings)}
    ${settings.showTip && tip ? `<article class="tip-card">
      <p class="eyebrow">Consejo del día</p>
      <p class="tip-text">${esc(tip.text)}</p>
      <span class="tip-moment">${esc(tip.moment)}</span>
    </article>` : ''}`;
  observed(ctx.root.querySelector('[data-open-iphone]'), 'click', () => openIphoneAccess(ctx), ctx);
  observed(ctx.root.querySelector('[data-daily-plan]'), 'click', () => ctx.go('plan'), ctx);
  observed(ctx.root.querySelector('[data-correct-day]'), 'click', () => openDailyHistory(ctx, day, 'today'), ctx);
  bindDailyRows(ctx, ctx.root, day, entry);
  bindOptionalPractice(ctx);
  const oldPoem = Object.values(records).find(record => record.poetry?.state === 'open');
  if (oldPoem) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn';
    button.textContent = 'Continuar reto anterior · ' + oldPoem.poetry.poem.title;
    ctx.root.querySelector('[data-optional-practice]').after(button);
    observed(button, 'click', () => openRecovery(ctx, oldPoem), ctx);
  }
}

function openDailyHistory(ctx, day, origin = 'progress') {
  const entry = Daily.getDay(ctx.data, day);
  const dialog = openDialog(ctx, 'Mi día · ' + dayLabel(day), dailyRowsHTML(entry) + dailyCloseHTML(entry, false, true));
  dialog.classList.add('daily-history-dialog');
  dialog.dataset.origin = origin;
  bindDailyRows(ctx, dialog, day, entry);
  return dialog;
}
function dailyHistoryHTML(data){
  const days=Object.values(data.daily?.days||{}).sort((a,b)=>b.day.localeCompare(a.day));
  if (!days.length) return '';
  return `<details class="card daily-history">
    <summary>Historial de días y cierres (${days.length})</summary>
    <p class="field-hint">Cada fecha conserva su agenda. Puedes revisar las casillas, corregir una respuesta o cerrar un día anterior.</p>
    ${days.map(d=>`<button type="button" class="history-line" data-daily-history="${esc(d.day)}">
      <strong>${esc(dayLabel(d.day))}</strong><em>${esc(dailyStatuses[d.status] || d.status)}</em>
    </button>`).join('')}
  </details>`;
}
function dailyRewardCards(data, day, usedToday) {
  const current = Daily.getDay(data, day);
  const actions = entry => {
    const date = esc(entry.day);
    if (entry.status === 'recovery-pending') {
      return `<button type="button" class="btn primary" data-daily-poetry="${date}">Continuar poesía</button>`;
    }
    if (!entry.reward?.eligible && !entry.reward?.usedDay) return '';
    return `<button type="button" class="btn primary" data-daily-view="${date}">Ver prompt</button>
      ${entry.reward.eligible && !entry.reward.usedDay && !usedToday ?
        `<button type="button" class="btn quiet" data-daily-use="${date}">Elegir para hoy</button>` : ''}`;
  };
  const today = () => {
    if (current.status === 'recovery-pending') {
      return `<h2>Poesía pendiente</h2>
        <p>Completa una lectura breve para obtener la recompensa de hoy. Tus respuestas No se conservan.</p>${actions(current)}`;
    }
    if (current.reward?.eligible) {
      return `<h2>Recompensa disponible</h2>
        <p>${esc(dailyStatuses[current.status])} · ${esc(current.reward.topic)}</p>
        <p class="field-hint">Puedes ver y copiar tu prompt cuando quieras.</p>
        <div class="row">${actions(current)}</div>`;
    }
    if (!dailyEnabled(data)) return importPlanCTA();
    if (!current.evaluation.scheduled) {
      return '<h2>Sin actividades previstas</h2><p>La recompensa se genera al cerrar un día con actividades.</p>';
    }
    const missing = current.snapshot.filter(row => current.evaluation.missing.includes(row.id));
    return `<h2>Día abierto</h2>
      ${missing.length ? `<p>${missing.length === 1 ? 'Te falta 1 respuesta' : 'Te faltan ' + missing.length + ' respuestas'} antes de cerrar el día.</p>
        <details class="daily-missing"><summary>Ver actividades pendientes</summary>
          <ul>${missing.map(row=>`<li>${esc(dailyPeriod(row))} · ${esc(row.name)}</li>`).join('')}</ul>
        </details>` : '<p>Ya respondiste todas las casillas. Pulsa «Cerrar mi día» en Hoy para confirmar el cierre.</p>'}
      <p class="field-hint">Con todo en Sí, recibes tu recompensa al cerrar. Si hay algún No, primero puedes completar una poesía breve. El descanso necesario se respeta.</p>
      <button type="button" class="btn primary" data-go="today">Volver a Hoy</button>`;
  };
  const earlier = Object.values(data.daily?.days || {}).filter(d => d.day !== day &&
    (d.reward || d.status === 'recovery-pending')).sort((a,b)=>b.day.localeCompare(a.day));
  return `<section class="card reward-card daily-rewards" data-reward-state="${esc(current.status)}">
      ${today()}
    </section>
    ${earlier.length ? `<section class="card reward-card">
      <h2>Otros días</h2>
      ${earlier.map(d => `<article class="reward-row">
        <div><strong>${esc(dayLabel(d.day))} · ${esc(dailyStatuses[d.status])}</strong>
          ${d.reward?.eligible ? `<small>${esc(d.reward.topic)}${d.reward.usedDay ? ' · utilizada ' + dayLabel(d.reward.usedDay) : ''}</small>` : ''}
        </div>
        ${actions(d)}
      </article>`).join('')}
    </section>` : ''}`;
}

function dailyPreparationsHTML(settings,day){const rows=(settings.dailyPlan.preparations||[]).filter(r=>r.days.includes(weekDay(day)));return rows.length?'<aside class="card daily-preparations"><h2>Preparación libre</h2>'+rows.map(r=>'<p><strong>'+esc(dailyTime(r))+'</strong> · '+esc(r.name)+'</p>').join('')+'<p class="field-hint">Es margen libre de preparación. No añade una obligación ni una casilla al total.</p><button type="button" class="btn quiet" data-daily-plan>Editar margen en Mi plan</button></aside>':'';}
