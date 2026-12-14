import {validNativeCues} from './voices.js';
import {guide,seed} from './plantilla.js';
import { esc, dayShift, weekDay } from './shared.js';
import { defaultPoetry, validPoetrySettings, renderPoetrySettings } from './poetry.js';

const week = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const weekOrder = [1, 2, 3, 4, 5, 6, 0];
const allDays = [0, 1, 2, 3, 4, 5, 6];
const kinds = { general: 'Otro hábito', reading: 'Lectura', english: 'Inglés', movement: 'Movimiento' };
const moments = ['Al empezar', 'Al practicar', 'Al descansar', 'Al volver'];
const clockPattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const datePattern = /^(?:19|20|21)\d{2}-\d{2}-\d{2}$/;
const topics = { agenda: 'Agenda', rest: 'Descanso', goals: 'Objetivos', settings: 'Preferencias' };
const validText = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const integer = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const object = v => !!v && typeof v === 'object' && !Array.isArray(v);
const checked = v => v ? ' checked' : '';
const selected = v => v ? ' selected' : '';
const cap = str => str[0].toUpperCase() + str.slice(1);
const zoneFormats = new Map();
let activeTopic = 'agenda';
let activeDay = null;

function habit(id, name, start, end, kind, minimum, track = true, days = allDays) {
  return { id, name, start, end, days: [...days], kind, minimum, track };
}

// Una copia antigua solo recibe los campos introducidos en 0.2. Conserva todas sus franjas.
export function addNewSettings(settings, local) {
  if (!object(settings)) return settings;
  const updated={...settings};
  if (!Object.hasOwn(updated,'minFocusMinutes')) updated.minFocusMinutes=local?.minFocusMinutes ?? 2;
  if (!Object.hasOwn(updated,'warmupMinutes')) updated.warmupMinutes=local?.warmupMinutes ?? 5;
  if (!Object.hasOwn(updated,'poetry')) updated.poetry=local?.poetry ?? defaultPoetry();
  return updated;
}

export function guideFor(settings) {
  return settings.guide ?? guide;
}
function wakeScript(pattern,name) {
  return pattern.replace('{nombre}',()=>name);
}
export function defaultSettings() {
  const initial=seed(habit,allDays);
  return {
    ...initial,
    focusMinutes: 10, minFocusMinutes: 2, warmupMinutes: 5, poetry: defaultPoetry(),
    steps: [15, 20, 25, 35, 45, 60], panelReminders: false,
    yoga: guide.yogaItems.map(() => ({ done: false, note: '' })),
    wakeScript: wakeScript(guide.wakePattern,initial.name), showTip: true,
    tips: [
      ['Al empezar', 'Deja el libro abierto en el párrafo donde quieres empezar.'],
      ['Al empezar', 'Elige una frase en inglés que te gustaría usar hoy.'],
      ['Al empezar', 'Antes de poner el temporizador, decide qué vas a practicar.'],
      ['Al practicar', 'Cierra el libro un momento y cuenta una idea con tus palabras.'],
      ['Al practicar', 'Escucha una frase, haz una pausa y prueba a decirla de memoria.'],
      ['Al practicar', 'Si aparece una tarea pendiente, anótala y vuelve a la línea que leías.'],
      ['Al descansar', 'Deja una marca donde terminaste para encontrar el hilo mañana.'],
      ['Al descansar', 'Puedes cerrar el bloque con una sola idea que quieras conservar.'],
      ['Al descansar', 'Reserva el final de la tarde para dejar preparado tu próximo comienzo.'],
      ['Al volver', 'Busca una palabra conocida en el último párrafo y sigue desde ahí.'],
      ['Al volver', 'Si hoy cabe poco, elige una acción que puedas describir al terminar.'],
      ['Al volver', 'Escribe qué te ayudó a retomar y déjalo a mano para otro día.'],
    ].map(([moment, text]) => ({ moment, text })),
  };
}

function validDate(value) {
  if (typeof value !== 'string' || !datePattern.test(value)) return false;
  const instant = new Date(value + 'T12:00:00Z');
  return Number.isFinite(instant.getTime()) && instant.toISOString().slice(0, 10) === value;
}

function validZone(value) {
  if (!validText(value, 100) || !/^[A-Za-z0-9_+/.-]+$/.test(value) || /^[+-]/.test(value)) return false;
  try { new Intl.DateTimeFormat('es', { timeZone: value }); return true; }
  catch { return false; }
}

function validHabit(item) {
  return object(item) && typeof item.id === 'string' && /^[\w-]{1,100}$/.test(item.id)
    && validText(item.name, 100) && typeof item.kind === 'string' && Object.hasOwn(kinds, item.kind)
    && typeof item.start === 'string' && typeof item.end === 'string'
    && clockPattern.test(item.start) && clockPattern.test(item.end) && item.end > item.start
    && Array.isArray(item.days) && item.days.length > 0 && item.days.length <= 7
    && item.days.every(d => integer(d, 0, 6)) && new Set(item.days).size === item.days.length
    && typeof item.track === 'boolean' && validText(item.minimum, 240);
}

function validGuide(g) {
  const texts=(list,max,limit=20)=>Array.isArray(list) && list.length>0 && list.length<=limit && list.every(t=>validText(t,max));
  if (!object(g) || !['agendaTitle','restLabel','restNote','yogaTitle','movementNote','wakePattern'].every(k=>validText(g[k],3000))) return false;
  if (!texts(g.agendaNotes,1000) || !texts(g.stageNotes,1000) || !texts(g.rewardTopics,200,100) ||
      !texts(g.yogaItems,200) || g.yogaItems.length!==5 || !Array.isArray(g.goals) ||
      g.goals.length>20 || !g.goals.every(row=>texts(row,1000) && row.length===2)) return false;
  const w=g.warmup;
  return w===null || (object(w) && validText(w.author,120) && validText(w.title,240) && typeof w.videoId==='string' &&
    /^[A-Za-z0-9_-]{11}$/.test(w.videoId) && integer(w.offset,0,86400));
}
export function validateSettings(s) {
  if (!object(s) || !validText(s.name, 80) || !validZone(s.zone) || !validDate(s.startDate)) return false;
  if (Object.hasOwn(s,'guide') && !validGuide(s.guide)) return false;
  if(Object.hasOwn(s,'dailyPlan')&&!validateDailyPlan(s.dailyPlan))return false;
  if(!validNativeCues(s.nativeCues))return false;
  if (!integer(s.minFocusMinutes, 0, 240) || !integer(s.warmupMinutes, 1, 120) || !validPoetrySettings(s.poetry)) return false;
  if (!Array.isArray(s.stageStarts) || s.stageStarts.length !== 3) return false;
  const dates = [s.startDate, ...s.stageStarts];
  if (!dates.every((v, i) => validDate(v) && (!i || v > dates[i - 1]))) return false;
  if (Object.hasOwn(s, 'panelReminders') && typeof s.panelReminders !== 'boolean') return false;
  if (!integer(s.focusMinutes, 1, 240) || !Array.isArray(s.steps) || !s.steps.length || s.steps.length > 24
    || !s.steps.every((v, i) => integer(v, 1, 240) && (i === 0 || v > s.steps[i - 1]))) return false;
  if (![s.bedTimes, s.wakeTimes].every(a => Array.isArray(a) && a.length === 7 && a.every(v => typeof v === 'string' && clockPattern.test(v)))) return false;
  if (!(s.awakeMinutes === null || integer(s.awakeMinutes, 0, 600)) || typeof s.lateBedConfirmed !== 'boolean') return false;
  if (!Array.isArray(s.plan) || s.plan.length > 100 || !s.plan.every(validHabit)
    || new Set(s.plan.map(v => v.id)).size !== s.plan.length) return false;
  if (!Array.isArray(s.yoga) || s.yoga.length !== guideFor(s).yogaItems.length
    || !s.yoga.every(v => object(v) && typeof v.done === 'boolean' && typeof v.note === 'string' && v.note.length <= 600)) return false;
  return validText(s.wakeScript, 3000) && typeof s.showTip === 'boolean' && Array.isArray(s.tips)
    && s.tips.length >= 1 && s.tips.length <= 100
    && s.tips.every(v => object(v) && validText(v.moment, 60) && validText(v.text, 500));
}

// Compare civil dates in their named zone. UTC here is just the coordinate system
// for wall-clock fields, not the assumed offset of the user's clock.
function localFormatter(zone) {
  if (!zoneFormats.has(zone)) {
    if (zoneFormats.size >= 8) zoneFormats.clear();
    zoneFormats.set(zone, new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }));
  }
  return zoneFormats.get(zone);
}

function asWallTime(instant, formatter) {
  const fields = Object.fromEntries(formatter.formatToParts(instant).map(p => [p.type, p.value]));
  return Date.UTC(+fields.year, fields.month - 1, +fields.day, +fields.hour, +fields.minute, +fields.second);
}

function wallInstants(date, time, zone) {
  const target = Date.parse(date + 'T' + time + ':00Z');
  const formatter = localFormatter(zone);
  const dayMs = 86400000;
  const offsets = new Set([target - dayMs, target, target + dayMs].map(t => asWallTime(t, formatter) - t));
  return [...offsets].map(offset => target - offset)
    .filter(t => asWallTime(t, formatter) === target).sort((a, b) => a - b);
}

export function sleepWindow(night, bedTime, wakeTime, zone, awakeMinutes = null) {
  const morning = dayShift(night, 1);
  // A bedtime after midnight still belongs to the night named in the schedule.
  const bedDate = bedTime <= wakeTime ? morning : night;
  const beds = wallInstants(bedDate, bedTime, zone);
  const wakes = wallInstants(morning, wakeTime, zone);
  if (!beds.length || !wakes.length) return { minutes: null, estimated: null, clockChange: 'gap' };
  const minutes = (wakes[0] - beds[0]) / 60000;
  return { minutes, estimated: awakeMinutes === null ? null : Math.max(0, minutes - awakeMinutes),
    clockChange: beds.length > 1 || wakes.length > 1 ? 'fold' : null };
}

function formatDate(day) {
  const [year, month, date] = day.split('-');
  return [date, month, year].join('/');
}

function duration(minutes) {
  return Math.floor(minutes / 60) + ' h ' + String(minutes % 60).padStart(2, '0') + ' min';
}

function field(label, name, value, attrs = '', type = 'text') {
  return '<label class="field"><span>' + esc(label) + '</span><input type="' + type + '" name="' + name +
    '" value="' + esc(String(value)) + '" ' + attrs + '></label>';
}

function area(label, name, value, max, required = false) {
  return '<label class="field"><span>' + esc(label) + '</span><textarea name="' + name + '" rows="2" maxlength="' + max +
    '"' + (required ? ' required' : '') + '>' + esc(value) + '</textarea></label>';
}

function saveButton(label) {
  return '<p class="plan-form-foot"><button type="submit" class="btn primary">' + esc(label) + '</button></p>';
}

function dayPicker(days) {
  return '<fieldset class="plan-day-pick"><legend>Días de la semana</legend>' + weekOrder.map(i =>
    '<label><input type="checkbox" name="days" value="' + i + '"' + checked(days.includes(i)) + '><span>' +
    cap(week[i].slice(0, 3)) + '</span></label>').join('') + '</fieldset>';
}

function editSlot(item, isNew) {
  return '<form data-pform="habit" data-id="' + esc(item.id) + '" class="plan-fields">' +
    field('Actividad', 'name', item.name, 'maxlength="100" required') +
    '<div class="grid2">' + field('Desde (24 h)', 'start', item.start, 'required', 'time') +
    field('Hasta (24 h)', 'end', item.end, 'required', 'time') + '</div>' + dayPicker(item.days) +
    '<label class="field"><span>Tipo de registro</span><select name="kind">' + Object.entries(kinds).map(([value, label]) =>
      '<option value="' + value + '"' + selected(value === item.kind) + '>' + label + '</option>').join('') +
    '</select></label>' + field('Versión mínima', 'minimum', item.minimum, 'maxlength="240" required') +
    '<label class="plan-toggle"><input name="track" type="checkbox"' + checked(item.track) +
    '> Presentar en Hoy y contar en el seguimiento</label>' + saveButton(isNew ? 'Añadir franja' : 'Guardar franja') + '</form>';
}

function agenda(s) {
  const day = activeDay ?? weekDay(s.startDate);
  const slots = s.plan.filter(item => item.days.includes(day)).sort((a, b) => a.start.localeCompare(b.start));
  const newItem = habit('', '', '12:00', '12:05', 'general', 'Dedicar un momento a la práctica', false, [day]);
  return '<section class="card plan-section"><h2>Agenda semanal</h2><p class="muted">Borrador desde el ' +
    formatDate(s.startDate) + '. Abre una franja para ajustar sus horas o su mínimo.</p>' +
    '<div class="plan-week" aria-label="Elegir día">' + weekOrder.map(i =>
      '<button type="button" data-pday="' + i + '" aria-label="' + week[i] + '" aria-pressed="' + (day === i) + '">' +
      cap(week[i].slice(0, 3)) + '</button>').join('') + '</div>' +
    '<div class="plan-slots">' + (slots.length ? slots.map(item =>
      '<details><summary><span class="plan-clock">' + esc(item.start) + '–' + esc(item.end) + '</span><span><b>' + esc(item.name) +
      '</b><small>' + (item.track ? 'Con seguimiento' : 'Solo en la agenda') +
      '</small></span><span class="plan-chevron" aria-hidden="true">⌄</span></summary>' + editSlot(item, false) + '</details>').join('')
      : '<p class="muted">Este día tiene la agenda libre.</p>') +
    '</div><details class="plan-add"><summary>Añadir una franja</summary>' + editSlot(newItem, true) +
    '</details></section><section class="card plan-section"><h2>'+esc(guideFor(s).agendaTitle)+'</h2>'+
    guideFor(s).agendaNotes.map(note=>'<p>'+esc(note)+'</p>').join('')+'</section>';
}

function sleepRows(s, today) {
  const monday = dayShift(today, -((weekDay(today) + 6) % 7));
  return weekOrder.map((bedDay, index) => {
    const wakeDay = (bedDay + 1) % 7;
    const night = dayShift(monday, index);
    const result = sleepWindow(night, s.bedTimes[bedDay], s.wakeTimes[wakeDay], s.zone, s.awakeMinutes);
    const next = dayShift(night, 1);
    const asleep = result.estimated;
    const warn = result.minutes !== null && (asleep ?? result.minutes) < 420;
    const foot = result.clockChange === 'gap' ? 'Esta hora desaparece con el cambio de reloj. Ajusta el horario.'
      : result.clockChange === 'fold' ? 'Hora repetida por cambio de reloj. Se usa la primera ocurrencia.' : '';
    return '<fieldset class="plan-sleep-row"><legend>' + cap(week[bedDay]) + ' → ' + week[wakeDay] + '</legend><div class="plan-sleep-cells">' +
      field('Acostarme', 'bed-' + bedDay, s.bedTimes[bedDay], 'required', 'time') +
      field('Despertar', 'wake-' + wakeDay, s.wakeTimes[wakeDay], 'required', 'time') +
      '<div class="plan-rest-result"><small>En cama · mañana del ' + formatDate(next).slice(0, 5) + '</small><b>' +
      (result.minutes === null ? 'Por revisar' : duration(result.minutes)) + '</b><small>' +
      (asleep === null ? 'Sueño sin estimar' : 'Sueño estimado · ' + duration(asleep)) + '</small></div></div>' +
      (warn ? '<p class="plan-warning">Menos de 7 h ' + (asleep !== null ? 'de sueño estimado.' : 'disponibles en cama.') +
        ' Para reservar siete horas, la hora objetivo de estar dormido sería '+esc(beforeWake(s.wakeTimes[wakeDay],420))+'. Acuéstate antes si necesitas tiempo para conciliar el sueño o más descanso. No se ha cambiado tu hora guardada.</p>' : '') +
      (foot ? '<p class="plan-warning">' + foot + '</p>' : '') + '</fieldset>';
  }).join('');
}

function rest(s, day) {
  return '<section class="card plan-section"><h2>Mi semana de descanso</h2><p class="muted">Cada fila une una noche con el despertar de la mañana siguiente. La semana se calcula en ' +
    esc(s.zone) + '. Los horarios guardados aquí sirven para planificar. La alarma se configura en Reloj.</p>' +
    '<p>El NHLBI sitúa la referencia habitual de sueño adulto en 7–9 horas. El tiempo que pasas despierto en la cama reduce el sueño estimado. ' +
    '<a href="https://www.nhlbi.nih.gov/es/salud/sueno/cuanto-dormir" target="_blank" rel="noreferrer">Recomendación del NHLBI</a> · ' +
    '<a href="https://www.cdc.gov/sleep/about/" target="_blank" rel="noreferrer">Rangos por edad de los CDC</a>.</p>' +
    '<form data-pform="sleep">' + field('Minutos despierto por noche (estimación opcional)', 'awake', s.awakeMinutes ?? '',
      'min="0" max="600" step="1" placeholder="Sin estimar"', 'number') +
    '<p class="muted">Incluye el tiempo en conciliar el sueño y los despertares. Esta estimación se aplica a toda la semana.</p>' +
    '<div data-sleep-rows>' + sleepRows(s, day) + '</div>' +
    '<label class="plan-toggle"><input type="checkbox" name="late"' + checked(s.lateBedConfirmed) +
    '> '+esc(guideFor(s).restLabel)+'</label>' +
    (s.lateBedConfirmed ? '' : '<p class="muted">'+esc(guideFor(s).restNote)+'</p>') +
    saveButton('Guardar horarios de descanso') + '</form></section>';
}

function goals(s) {
  const notes=guideFor(s);
  const dates = [s.startDate, ...s.stageStarts];
  return '<section class="card plan-section"><h2>Mis objetivos a largo plazo</h2><ul class="plan-goals">' +
    notes.goals.map(([label,note])=>'<li><b>'+esc(label)+'</b><span>'+esc(note)+'</span></li>').join('')+'</ul></section>'+
    '<section class="card plan-section"><h2>Etapas de revisión</h2><p class="muted">Las fechas sirven para revisar qué encaja en tu semana. Cada ajuste de horarios, duración o carga lo decides tú.</p>' +
    '<form data-pform="stages"><div class="plan-stages">' + dates.map((v, i) => '<div>' +
      field('Inicio de etapa ' + (i + 1), 'stage-' + i, v, 'required min="1900-01-01" max="2199-12-31"', 'date') +
      '<small>' + (dates[i + 1] ? 'Hasta el ' + formatDate(dayShift(dates[i + 1], -1)) : 'Sin fecha final') + '</small></div>').join('') +
    '</div>'+notes.stageNotes.map(note=>'<p>'+esc(note)+'</p>').join('')+
    saveButton('Guardar fechas de revisión') + '</form></section><section class="card plan-section"><h2>'+esc(notes.yogaTitle)+'</h2>' +
    '<p class="muted">Anota lo que averigües y marca cada paso cuando lo hayas comprobado.</p><form data-pform="yoga">' +
    notes.yogaItems.map((label, i) => '<div class="plan-yoga-row"><label class="plan-toggle"><input type="checkbox" name="done-' + i + '"' +
      checked(s.yoga[i].done) + '>' + esc(label) + '</label>' + field('Nota · ' + label, 'yoga-' + i, s.yoga[i].note,
        'maxlength="600" placeholder="Pendiente de concretar"') + '</div>').join('') +
    '<p>'+esc(notes.movementNote)+' ' +
    '<a href="https://www.nccih.nih.gov/health/yoga-effectiveness-and-safety/" target="_blank" rel="noreferrer">Guía del NCCIH sobre yoga</a>.</p>' +
    saveButton('Guardar preparación') + '</form></section>';
}

function preferences(s) {
  return '<section class="card plan-section"><h2>Perfil y atención</h2><form data-pform="profile" class="plan-fields"><div class="grid2">' +
    field('Nombre', 'name', s.name, 'maxlength="80" required autocomplete="given-name"') +
    field('Zona horaria IANA', 'zone', s.zone, 'maxlength="100" required list="plan-zones" autocapitalize="none" spellcheck="false"') +
    '</div><datalist id="plan-zones">' + [...new Set([s.zone,'UTC','Europe/Madrid','America/Mexico_City','Asia/Tokyo'])].map(z =>
      '<option value="' + esc(z) + '"></option>').join('') + '</datalist><div class="grid2">' +
    field('Duración inicial del foco (min)', 'focus', s.focusMinutes, 'min="1" max="240" step="1" required', 'number') +
    field('Escalones para revisar (minutos separados por comas)', 'steps', s.steps.join(', '), 'maxlength="160" required') +
    '</div><p class="muted">Elige los escalones en orden creciente según tu experiencia. Se proponen durante la revisión semanal.</p>' +
    '<div class="grid2">' +
    field('Versión mínima (min · 0 sin cuenta regresiva)', 'minFocusMinutes', s.minFocusMinutes, 'min="0" max="240" step="1" required', 'number') +
    field('Calentamiento propuesto (min)', 'warmupMinutes', s.warmupMinutes, 'min="1" max="120" step="1" required', 'number') + '</div>' +
    '<label class="plan-toggle"><input type="checkbox" name="panelReminders"' + checked(s.panelReminders) +
    '> Avisarme del comienzo de una práctica solo mientras Hoy está abierto y visible</label>' +
    saveButton('Guardar preferencias') + '</form></section><div data-poetry-settings></div>' +
    '<section class="card plan-section"><h2>Guion para despertar</h2><p class="muted">Puedes traer tu propia grabación de este texto a Voces.</p>' +
    '<form data-pform="script">' + area('Texto para la voz', 'script', s.wakeScript, 3000, true) + saveButton('Guardar guion') + '</form></section>' +
    '<section class="card plan-section"><h2>Consejo diario</h2><form data-pform="tips"><label class="plan-toggle">' +
    '<input type="checkbox" name="showTip"' + checked(s.showTip) + '> Mostrar un consejo al abrir Hoy, fuera de las sesiones</label>' +
    '<details class="plan-tips"><summary>Editar los ' + s.tips.length + ' consejos</summary>' +
    s.tips.map((v, i) => '<div class="plan-tip-row">' + field('Momento del consejo ' + (i+1), 'moment-' + i, v.moment, 'maxlength="60" required list="plan-moments"') +
      area('Consejo ' + (i+1), 'tip-' + i, v.text, 500, true) + '</div>').join('') +
    '</details><datalist id="plan-moments">' + moments.map(m => '<option value="' + m + '"></option>').join('') +
    '</datalist>' + saveButton('Guardar consejos') + '</form></section>';
}

function readSleep(form, initial) {
  return { ...initial,
    bedTimes: allDays.map(i => form.get('bed-' + i)),
    wakeTimes: allDays.map(i => form.get('wake-' + i)),
    awakeMinutes: form.get('awake') === '' ? null : Number(form.get('awake')), lateBedConfirmed: form.has('late'),
  };
}

// Only patch fields in the submitted section. Refuse to overwrite an intervening edit.
function patchSettings(live, original, changes) {
  for (const key of Object.keys(changes)) {
    if (JSON.stringify(live[key]) !== JSON.stringify(original[key])) throw new Error('Este ajuste cambió en otra ventana. Vuelve a abrir Plan y revisa los valores.');
  }
  Object.assign(live, changes);
}

function applyForm(type, form, id, initial, live) {
  const str = name => String(form.get(name) ?? '').trim();
  switch (type) {
    case 'habit': {
      const item = habit(id || crypto.randomUUID(), str('name'), str('start'), str('end'), str('kind'),
        str('minimum'), form.has('track'), form.getAll('days').map(Number));
      if (!validHabit(item)) throw new Error('Escribe un nombre y un mínimo, elige al menos un día y una hora final posterior al inicio.');
      const overlaps = live.plan.find(other => other.id !== id && other.start < item.end && other.end > item.start &&
        item.days.some(d => other.days.includes(d)));
      if (overlaps) throw new Error('La franja coincide con «' + overlaps.name + '». Elige otra hora u otros días.');
      if (!id) live.plan.push(item);
      else {
        const i = live.plan.findIndex(entry => entry.id === id);
        if (i === -1 || JSON.stringify(live.plan[i]) !== JSON.stringify(initial.plan.find(entry => entry.id === id)))
          throw new Error('Esta franja cambió. Abre Plan de nuevo para ver la versión guardada.');
        live.plan[i] = item;
      }
      break;
    }
    case 'profile': {
      const name = str('name'), zone = str('zone');
      if (!validZone(zone)) throw new Error('Introduce una zona IANA reconocida, por ejemplo UTC.');
      const parts = str('steps').split(',').map(v => v.trim());
      if (!parts.every(v => /^\d+$/.test(v))) throw new Error('Escribe minutos enteros separados por comas, como 15, 20, 25.');
      const steps = parts.map(Number);
      if (!steps.every((v, i) => integer(v, 1, 240) && (!i || v > steps[i-1])) || steps.length > 24)
        throw new Error('Los escalones deben ser crecientes, de 1 a 240 minutos y sin duplicados.');
      const changes = { name, zone, steps, focusMinutes: Number(str('focus')), panelReminders: form.has('panelReminders'),
        minFocusMinutes: Number(str('minFocusMinutes')), warmupMinutes: Number(str('warmupMinutes')) };
      const pattern=guideFor(initial).wakePattern;
      if (name !== initial.name && live.wakeScript === wakeScript(pattern,initial.name)) changes.wakeScript=wakeScript(pattern,name);
      patchSettings(live, initial, changes); break;
    }
    case 'sleep': {
      const { bedTimes, wakeTimes, awakeMinutes, lateBedConfirmed } = readSleep(form, initial);
      patchSettings(live, initial, { bedTimes, wakeTimes, awakeMinutes, lateBedConfirmed }); break;
    }
    case 'stages': {
      const dates = [0,1,2,3].map(i => str('stage-' + i));
      if (!dates.every((d,i) => validDate(d) && (!i || d > dates[i-1])))
        throw new Error('Las cuatro fechas deben ser válidas y estar ordenadas desde la primera etapa.');
      patchSettings(live, initial, { startDate: dates[0], stageStarts: dates.slice(1) }); break;
    }
    case 'yoga':
      patchSettings(live, initial, { yoga: guideFor(initial).yogaItems.map((_, i) => ({ done: form.has('done-' + i), note: str('yoga-' + i) })) }); break;
    case 'tips':
      patchSettings(live, initial, { showTip: form.has('showTip'), tips: initial.tips.map((_, i) => ({ moment: str('moment-' + i), text: str('tip-' + i) })) }); break;
    case 'script':
      patchSettings(live, initial, { wakeScript: str('script') }); break;
    default:
      throw new Error('No se reconoce este formulario.');
  }
  if (!validateSettings(live)) throw new Error('Revisa los valores antes de guardar. Los textos obligatorios deben contener al menos una palabra.');
}

export function renderPlan(ctx) {
  const { root } = ctx;
  const initial = structuredClone(ctx.data.settings);
  const views = { agenda:s=>s.dailyPlan?.activities?.length?dailyAgenda(s,ctx.day):agenda(s), rest: s => rest(s, ctx.day), goals, settings: preferences };
  root.innerHTML = '<div class="plan-view"><header class="page-head"><div><h1>Mi plan</h1><p class="muted">Horarios, descanso y objetivos a tu ritmo.</p></div></header>' +
    (initial.dailyPlan ? '' : '<section class="card plan-loader"><p>Elige tu archivo de NEUROX para ver las actividades de cada día.</p><button class="btn primary" type="button" data-apply-plan>Aplicar mi plan diario</button></section>') +
    '<div class="plan-nav" aria-label="Secciones del plan">' + Object.entries(topics).map(([key,label]) =>
      '<button type="button" data-ptopic="' + key + '" aria-pressed="' + (key === activeTopic) + '">' + label + '</button>').join('') +
    '</div><div class="plan-content">' + views[activeTopic](initial) + '</div></div>';
  if (activeTopic === 'settings') renderPoetrySettings(ctx, root.querySelector('[data-poetry-settings]'));
  for (const button of root.querySelectorAll('[data-ptopic]')) button.onclick = () => {
    activeTopic = button.dataset.ptopic; renderPlan(ctx);
    root.querySelector('[data-ptopic="' + activeTopic + '"]').focus();
  };
  for (const button of root.querySelectorAll('[data-pday]')) button.onclick = () => {
    activeDay = Number(button.dataset.pday); renderPlan(ctx);
    root.querySelector('[data-pday="' + activeDay + '"]').focus();
  };
  for (const element of root.querySelectorAll('[data-pform]')) element.onsubmit = async event => {
    event.preventDefault();
    const submit = element.querySelector('[type="submit"]');
    if (submit.disabled) return;
    submit.disabled = true;
    let error = element.querySelector('.plan-form-error');
    if (error) error.remove();
    try {
      const form = new FormData(element);
      await ctx.save(data => {if(element.dataset.pform.startsWith('daily-'))changeDailyForm(element.dataset.pform,form,element.dataset.id,Number(element.dataset.day),initial,data.settings);else applyForm(element.dataset.pform, form, element.dataset.id, initial, data.settings);});
      await ctx.refresh();
      ctx.flash('Cambios guardados.');
    } catch (e) {
      error = document.createElement('p'); error.className = 'plan-form-error'; error.setAttribute('role', 'alert');
      error.textContent = e.message || 'No se pudo guardar. Tus cambios anteriores se conservan.';
      submit.parentNode.before(error);
    } finally { submit.disabled = false; }
  };
  const sleepForm = root.querySelector('[data-pform="sleep"]');
  if (sleepForm) sleepForm.onchange = e => {
    if (!e.target.matches('input[type="time"],input[name="awake"]') || !sleepForm.checkValidity()) return;
    const updated = readSleep(new FormData(sleepForm), initial);
    const preview = document.createElement('div');
    preview.innerHTML = sleepRows(updated, ctx.day);
    const rows = sleepForm.querySelectorAll('.plan-sleep-row');
    preview.querySelectorAll('.plan-sleep-row').forEach((newRow, i) => {
      rows[i].querySelector('.plan-rest-result').replaceWith(newRow.querySelector('.plan-rest-result'));
      rows[i].querySelectorAll('.plan-warning').forEach(n => n.remove());
      rows[i].append(...newRow.querySelectorAll('.plan-warning'));
    });
  };
}

function beforeWake(time,minutes){const [h,m]=time.split(':').map(Number),total=((h*60+m-minutes)%1440+1440)%1440;return String(Math.floor(total/60)).padStart(2,'0')+':'+String(total%60).padStart(2,'0');}
function optionalClock(value){return value==null||value===''||typeof value==='string'&&clockPattern.test(value);}
function validDailyClock(row){return object(row)&&optionalClock(row.start)&&optionalClock(row.end)&&(row.cue==null||typeof row.cue==='string'&&row.cue.length<=240)&&(!(row.start&&row.end)||row.end>row.start);}
export function validateDailyPlan(config){
  if(config==null)return true;
  if(!object(config)||!(validText(config.version,100)||integer(config.version,1,1000000))||!object(config.challenge)||!validDate(config.challenge.startDate)||!validDate(config.challenge.endDate)||config.challenge.endDate<config.challenge.startDate||!Array.isArray(config.activities)||!config.activities.length||config.activities.length>100)return false;
  const validDays=days=>Array.isArray(days)&&days.length<=7&&new Set(days).size===days.length&&days.every(x=>integer(x,0,6));
  if(!config.activities.every(row=>object(row)&&typeof row.id==='string'&&/^[\w-]{1,100}$/.test(row.id)&&validText(row.name,100)&&Object.hasOwn(kinds,row.kind)&&['morning','afternoon','night'].includes(row.period)&&validDays(row.days)&&validDailyClock(row)&&validText(row.minimum,240)&&validText(row.target||row.minimum,500)&&['full','minimum'].includes(row.plannedMode||'full')&&typeof row.physical==='boolean'&&(row.sharedBlock==null||typeof row.sharedBlock==='string'&&row.sharedBlock.length<=100)&&(row.dayTimes==null||object(row.dayTimes)&&Object.entries(row.dayTimes).every(([d,t])=>/^[0-6]$/.test(d)&&validDailyClock(t)))&&(row.sets==null||integer(row.sets,1,100))&&(row.repetitions==null||integer(row.repetitions,1,1000))))return false;
  if(new Set(config.activities.map(r=>r.id)).size!==config.activities.length)return false;
  return config.preparations==null||Array.isArray(config.preparations)&&config.preparations.length<=30&&config.preparations.every(row=>object(row)&&validText(row.id,100)&&validText(row.name,100)&&validDays(row.days)&&validDailyClock(row));
}
function dailyResolved(row,day){return {...row,...row.dayTimes?.[String(day)]};}
function dailyClockText(row){return row.cue||(row.start?row.start+(row.end?'–'+row.end:''):'Horario por configurar');}
function dailyOverlapRows(config,day){
  const rows=[...config.activities.filter(r=>r.days.includes(day)).map(r=>dailyResolved(r,day)),...(config.preparations||[]).filter(r=>r.days.includes(day))].filter(r=>r.start&&r.end);
  const issues=[];
  for(let a=0;a<rows.length;a++)for(let b=a+1;b<rows.length;b++){
    const first=rows[a],second=rows[b];
    if(first.sharedBlock&&first.sharedBlock===second.sharedBlock&&first.start===second.start&&first.end===second.end)continue;
    if(first.start<second.end&&first.end>second.start)issues.push(first.name+' / '+second.name+' · '+first.start+'–'+first.end+' / '+second.start+'–'+second.end);
  }
  return issues;
}
function dailyEditRow(row,day,index,preparation=false){
  const current=dailyResolved(row,day);
  return '<details class="daily-plan-row"><summary><span class="plan-clock">'+esc(dailyClockText(current))+'</span><strong>'+esc(row.name)+'</strong><small>'+(preparation?'Preparación libre · sin casilla':esc(({morning:'Mañana',afternoon:'Tarde',night:'Noche'})[row.period] || 'Actividad'))+'</small></summary><form data-pform="'+(preparation?'daily-preparation':'daily-slot')+'" data-id="'+esc(row.id)+'" data-day="'+day+'" class="plan-fields">'+field('Actividad','name',row.name,'maxlength="100" required')+'<p class="field-hint">Ajuste de hora para '+esc(week[day])+'. También puedes dejar la hora en blanco.</p><div class="grid2">'+field('Desde · opcional','start',current.start||'','','time')+field('Hasta · opcional','end',current.end||'','','time')+'</div>'+field('Señal o franja sin hora exacta','cue',current.cue||'','maxlength="240" placeholder="Por ejemplo: después de una comida"')+dayPicker(row.days)+(preparation?'':field('Meta pequeña prevista','target',row.target||row.minimum,'maxlength="500" required')+field('Versión mínima','minimum',row.minimum,'maxlength="240" required')+'<label class="field">Objetivo previsto al comenzar<select name="plannedMode"><option value="full"'+selected((row.plannedMode||'full')==='full')+'>La meta indicada</option><option value="minimum"'+selected(row.plannedMode==='minimum')+'>El mínimo indicado</option></select></label>'+(row.sets!=null?'<div class="grid2">'+field('Series previstas','sets',row.sets,'min="1" max="100" step="1" required','number')+field('Repeticiones por serie · opcional','repetitions',row.repetitions??'','min="1" max="1000" step="1"','number')+'</div>':'')+(row.sharedBlock?'<p class="field-hint">Las dos actividades comparten el mismo bloque de tiempo. Editar este reloj ajusta también la otra comprobación del bloque.</p>':''))+'<p class="field-hint">Los días ya iniciados conservan su instantánea. Este ajuste no reescribe respuestas ni metas anteriores.</p>'+saveButton('Guardar esta actividad')+'</form></details>';
}
function dailyAgenda(s,today){
  const cfg=s.dailyPlan,day=activeDay??weekDay(today),issues=dailyOverlapRows(cfg,day);
  return '<section class="card plan-section"><h2>Mi lista diaria</h2><p>Elige un día para ver su horario. Abre una actividad para ajustar la meta y el mínimo.</p><div class="plan-week">'+weekOrder.map(i=>'<button type="button" data-pday="'+i+'" aria-pressed="'+(day===i)+'">'+cap(week[i].slice(0,3))+'</button>').join('')+'</div>'+(issues.length?'<div class="plan-warning" role="status"><strong>Horarios para revisar</strong><ul>'+issues.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul><p>Revisa las franjas que se solapan.</p></div>':'')+cfg.activities.filter(row=>row.days.includes(day)).map((row,i)=>dailyEditRow(row,day,i)).join('')+'</section><section class="card plan-section"><h2>Preparación libre</h2><p>Estos espacios quedan fuera de la lista de actividades.</p>'+((cfg.preparations||[]).filter(row=>row.days.includes(day)).map((row,i)=>dailyEditRow(row,day,i,true)).join('')||'<small>Sin preparaciones previstas para este día.</small>')+'</section><section class="card plan-section"><h2>Mi reto de constancia</h2><p>El reto cuenta los días cerrados con todas las respuestas en Sí.</p><form data-pform="daily-challenge"><div class="grid2">'+field('Primer día','startDate',cfg.challenge.startDate,'required','date')+field('Último día incluido','endDate',cfg.challenge.endDate,'required','date')+'</div>'+saveButton('Guardar intervalo del reto')+'</form></section><details class="card"><summary>Agenda anterior conservada</summary><p class="field-hint">Los registros de esta agenda se conservan por separado.</p>'+agenda(s)+'</details>';
}
function changeDailyForm(type,form,id,day,initial,live){
  if(JSON.stringify(live.dailyPlan)!==JSON.stringify(initial.dailyPlan))throw new Error('La lista cambió en otra ventana. Vuelve a abrir Mi plan antes de guardar.');
  const config=structuredClone(live.dailyPlan),str=name=>String(form.get(name)||'').trim();
  if(type==='daily-challenge')config.challenge={startDate:str('startDate'),endDate:str('endDate')};
  else{
    const rows=type==='daily-preparation'?config.preparations:config.activities,row=rows?.find(r=>r.id===id);
    if(!row)throw new Error('No se encontró esa actividad.');
    const clock={start:str('start'),end:str('end'),cue:str('cue')};
    if(clock.cue){clock.start='';clock.end='';}
    row.name=str('name');row.days=form.getAll('days').map(Number);
    if(type==='daily-preparation')Object.assign(row,clock);
    else{
      row.dayTimes={...(row.dayTimes||{}),[String(day)]:clock};row.target=str('target');row.minimum=str('minimum');row.plannedMode=str('plannedMode');
      if(row.sets!=null){row.sets=Number(str('sets'));row.repetitions=str('repetitions')===''?null:Number(str('repetitions'));}
      if(row.sharedBlock)for(const other of config.activities)if(other.id!==row.id&&other.sharedBlock===row.sharedBlock)other.dayTimes={...(other.dayTimes||{}),[String(day)]:{...clock}};
    }
  }
  config.version='agenda-'+Date.now();if(!validateDailyPlan(config))throw new Error('Revisa fechas, horas, días, metas y cantidades. Las horas finales deben ser posteriores al inicio.');live.dailyPlan=config;
}
