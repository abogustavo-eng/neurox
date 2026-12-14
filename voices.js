import {language,device} from './plantilla.js';
import { esc } from './shared.js';

const moments = {
  none: 'Sin asignar', wake: 'Despertar', start: 'Empezar',
  return: 'Retomar', finish: 'Cerrar una práctica', rest: 'Descanso'
};
const dayNames = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const week = [1, 2, 3, 4, 5, 6, 0];
const maxFileSize = 20 * 1024 * 1024;
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
let activePlayer = null;
let playbackRequest = 0;

export function validateVoiceMeta(voice) {
  return voice && typeof voice.id === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(voice.id)
    && typeof voice.name === 'string' && voice.name.trim().length > 0 && voice.name.length <= 100
    && typeof voice.hash === 'string' && /^[0-9a-f]{64}$/.test(voice.hash)
    && Object.hasOwn(moments, voice.moment)
    && Number.isSafeInteger(voice.bytes) && voice.bytes > 0 && voice.bytes <= maxFileSize
    && Number.isFinite(voice.duration) && voice.duration > 0
    && typeof voice.fileName === 'string' && voice.fileName.length > 0 && voice.fileName.length <= 220;
}

function wakeVoice(data) {
  return Object.values(data.voices).find(v => v.moment === 'wake');
}

export function alarmFingerprint(data) {
  const voice = wakeVoice(data);
  return JSON.stringify([
    data.settings.zone,
    data.settings.wakeTimes,
    [...data.alarm.days].sort((a, b) => a - b),
    voice?.id ?? null,
    voice?.hash ?? null
  ]);
}

function canConfirm(data) {
  return Boolean(wakeVoice(data)) && data.alarm.days.length > 0
    && data.alarm.days.every(day => timePattern.test(data.settings.wakeTimes[day]));
}

function sizeLabel(size) {
  if (size < 1024) return size + ' B';
  const mb = size >= 1024 * 1024;
  return (size / (mb ? 1024 * 1024 : 1024)).toLocaleString(language, {maximumFractionDigits: 1}) + (mb ? ' MiB' : ' KiB');
}

function durationLabel(seconds) {
  const whole = Math.ceil(seconds);
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
}

function releaseMedia(media, url) {
  media.pause();
  media.removeAttribute('src');
  media.load();
  URL.revokeObjectURL(url);
}

export function stopAudio() {
  playbackRequest++;
  if (!activePlayer) return;
  const {media, url, slot} = activePlayer;
  activePlayer = null;
  media.onended = media.onerror = null;
  releaseMedia(media, url);
  slot.replaceChildren();
}

async function readAudio(file) {
  if (!file.size) throw new Error('El archivo está vacío. Elige el audio original.');
  if (file.size > maxFileSize) throw new Error('El límite es de 20 MiB por archivo. Exporta una versión más corta o comprimida.');
  const knownExtension = /\.(mp3|m4a|aac|wav|ogg|opus|flac|aif|aiff|webm|caf)$/i.test(file.name);
  if (!file.type.startsWith('audio/') && (!knownExtension || file.type.startsWith('image/'))) {
    throw new Error('Elige un archivo de audio, por ejemplo MP3, M4A o WAV.');
  }
  if (!crypto.subtle) throw new Error('Abre NEUROX con el lanzador local o mediante HTTPS para comprobar archivos duplicados.');
  const media = document.createElement('audio');
  const url = URL.createObjectURL(file);
  let timer;
  let duration;
  try {
    duration = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('El navegador tardó demasiado en leer el audio. Prueba con un MP3, M4A o WAV más corto.')), 15000);
      media.onerror = () => reject(new Error('Este navegador no pudo leer el audio. Comprueba el archivo o expórtalo como MP3, M4A o WAV.'));
      media.onloadeddata = () => {
        if (Number.isFinite(media.duration) && media.duration > 0) resolve(media.duration);
        else reject(new Error('El archivo no contiene una duración de audio legible.'));
      };
      media.preload = 'auto';
      media.src = url;
      media.load();
    });
  } finally {
    clearTimeout(timer);
    media.onloadeddata = media.onerror = null;
    releaseMedia(media, url);
  }
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return {
    bytes: file.size, duration,
    fileName: file.name.slice(0, 220) || 'voz',
    hash: Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('')
  };
}

function rejectSession(data) {
  if (data.session) throw new Error('Termina la sesión antes de volver a las voces.');
}

function currentVoice(data, previous) {
  rejectSession(data);
  const voice = data.voices[previous.id];
  if (!voice || JSON.stringify(voice) !== JSON.stringify(previous)) {
    throw new Error('Esta voz cambió en otra ventana. Vuelve a abrir Voces para ver la versión guardada.');
  }
  return voice;
}

function assignMoment(voices, item, moment) {
  if (moment === 'wake') {
    for (const other of Object.values(voices)) {
      if (other.id !== item.id && other.moment === 'wake') other.moment = 'none';
    }
  }
  item.moment = moment;
}

function voiceCard(v) {
  const momentOptions = Object.entries(moments).map(([id, name]) =>
    `<option value="${id}" ${id === v.moment ? 'selected' : ''}>${name}</option>`).join('');
  return `<article class="voice-entry" data-voice="${esc(v.id)}">
    <div class="voice-line">
      <div><h3>${esc(v.name)}</h3><p class="voice-meta">${moments[v.moment]} · ${durationLabel(v.duration)} · ${sizeLabel(v.bytes)}</p></div>
      <button type="button" class="btn quiet" data-play>Escuchar</button>
    </div>
    <div class="voice-player" aria-live="polite"></div>
    <details class="voice-edit"><summary>Editar voz</summary>
      <form data-edit><div class="grid2">
        <label class="field">Nombre<input name="name" maxlength="100" required value="${esc(v.name)}"></label>
        <label class="field">Momento<select name="moment">${momentOptions}</select></label>
      </div><button class="btn quiet" type="submit">Guardar voz</button></form>
      <p class="voice-meta">Puedes guardar el original antes de reemplazar o eliminar la copia del navegador. Los audios se respaldan por separado del JSON.</p>
      <div class="voice-actions"><button type="button" class="btn quiet" data-download>Guardar archivo original</button>
      <button type="button" class="btn quiet" data-replace>Reemplazar audio</button>
      <button type="button" class="btn quiet voice-delete" data-delete>Eliminar voz</button></div>
      <input type="file" hidden data-file accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac,.aac,.aiff,.opus">
    </details>
  </article>`;
}

function alarmCard(data) {
  const voice = wakeVoice(data);
  const choices = Object.values(data.voices).map(v =>
    `<option value="${esc(v.id)}" ${v.id === voice?.id ? 'selected' : ''}>${esc(v.name)}</option>`).join('');
  const days = week.map(n => `<div class="voice-day">
    <label><input type="checkbox" name="day" value="${n}" ${data.alarm.days.includes(n) ? 'checked' : ''}> ${dayNames[n]}</label>
    <input type="time" name="time${n}" aria-label="Hora del ${dayNames[n].toLowerCase()}" value="${esc(data.settings.wakeTimes[n])}" required>
  </div>`).join('');
  const ready = canConfirm(data);
  const confirmed = ready && data.alarm.confirmed === alarmFingerprint(data);
  return `<section class="card alarm-card">
    <div class="voice-section-title"><h2>Alarma en el iPhone</h2>
    <span class="voice-state ${confirmed ? 'is-confirmed' : ''}">${confirmed ? 'Prueba confirmada por mí' : 'Pendiente de configurar/probar'}</span></div>
    <p>En ${esc(device)}, configura el tono, los días y las horas en Reloj. Crea una alarma por horario. Reloj usa la hora local del teléfono. Revisa las alarmas al viajar o cambiar de zona. La configuración de Reloj se revisa en el propio teléfono.</p>
    <form id="voice-alarm">
      <label class="field">Voz para despertar<select name="voice"><option value="">Elegir una voz</option>${choices}</select></label>
      <fieldset><legend>Días y horas de despertar</legend><div class="voice-days">${days}</div></fieldset>
      <p class="voice-meta">Horario de 24 horas · ${esc(data.settings.zone)}. Estas horas también se usan en el plan de descanso.</p>
      <button class="btn quiet" type="submit">Guardar configuración</button>
    </form>
    <details class="voice-guide"><summary>Preparar el tono y probarlo en Reloj</summary>
      <ol><li>Guarda el archivo original de tu voz en Archivos del iPhone. Abre GarageBand, crea una grabación y entra en Pistas. Desde el explorador de loops, abre Archivos y arrastra el audio al principio de la pista.</li>
      <li>Elige un fragmento de hasta 30 segundos. Vuelve a Mis canciones, selecciona el proyecto y usa Compartir → Tono. Escribe un nombre y exporta. <a href="https://support.apple.com/es-es/120692" target="_blank" rel="noopener noreferrer">Guía de GarageBand de Apple ↗</a></li>
      <li>En Reloj, abre Alarmas y toca +. Indica la hora, elige los días en Repetir y selecciona tu tono en Sonido. Guarda y comprueba que la alarma esté activada. <a href="https://support.apple.com/es-mx/guide/iphone/iph2909d3a74/ios" target="_blank" rel="noopener noreferrer">Guía de Reloj de Apple ↗</a></li>
      <li>Prueba el tono con una alarma cercana y la pantalla bloqueada. Después verifica el horario definitivo en Reloj y registra el resultado aquí.</li></ol>
      <p>Reloj conserva el tono que elijas hasta que lo cambies allí y sirve como respaldo opcional. La web reproduce voces al tocarlas; los avisos por hora se configuran y se prueban en Atajos del teléfono. Una alarma simultánea puede interferir con ellos.</p>
    </details>
    <div class="voice-test">
      <p data-test-info>${confirmed ? 'Has registrado la prueba para esta configuración.' : ready ? 'Confirma cuando hayas oído esta voz con el iPhone bloqueado y revisado la configuración en Reloj.' : 'Para registrar la prueba, importa una voz, asígnala a Despertar y selecciona al menos un día.'}</p>
      <button type="button" id="voice-test" class="btn quiet" ${!ready || confirmed ? 'disabled' : ''}>Registrar prueba con pantalla bloqueada</button>
    </div>
  </section>`;
}

function handleError(ctx, error) {
  const messages = {
    QuotaExceededError: 'Falta espacio en este navegador. Guarda copias de tus audios y libera espacio antes de volver a intentarlo.',
    NotReadableError: 'El dispositivo no pudo leer el archivo. Selecciona otra vez el original.'
  };
  ctx.flash(messages[error.name] || error.message || 'No se pudo guardar el cambio de audio.');
}

function listenAsync(ctx, element, event, task) {
  let busy = false;
  element.addEventListener(event, async e => {
    if (event === 'submit') e.preventDefault();
    if (busy) return;
    busy = true;
    try { await task(e); }
    catch (error) { handleError(ctx, error); }
    finally { busy = false; }
  });
}

async function saved(ctx, message) {
  await ctx.refresh();
  ctx.flash(message);
}

export async function listenTo(ctx, voice, slot) {
  stopAudio();
  const request = playbackRequest;
  const blob = await ctx.getBlob(voice.hash);
  if (request !== playbackRequest || !slot.isConnected) return;
  if (!blob) throw new Error('Falta el archivo de esta voz. Reemplázalo con tu original.');
  const media = document.createElement('audio');
  media.controls = true;
  media.setAttribute('aria-label', 'Escuchar ' + voice.name);
  const url = URL.createObjectURL(blob);
  activePlayer = {media, url, slot};
  media.onended = stopAudio;
  media.onerror = () => { stopAudio(); ctx.flash('El navegador no pudo reproducir el archivo. Puedes guardarlo o reemplazarlo.'); };
  slot.replaceChildren(media);
  media.src = url;
  try { await media.play(); }
  catch (error) {
    if (request !== playbackRequest) return;
    if (error.name === 'NotAllowedError') ctx.flash('Toca reproducir en el control de audio.');
    else { stopAudio(); throw new Error('No se pudo iniciar la reproducción. Prueba con el archivo original.'); }
  }
}

async function downloadVoice(ctx, voice) {
  const blob = await ctx.getBlob(voice.hash);
  if (!blob) throw new Error('Falta el archivo en este navegador. Usa tu copia original.');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = voice.fileName;
  link.href = url;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

function bindVoice(ctx, card, v) {
  const select = s => card.querySelector(s);
  listenAsync(ctx, select('[data-play]'), 'click', () => listenTo(ctx, v, select('.voice-player')));
  listenAsync(ctx, select('[data-download]'), 'click', () => downloadVoice(ctx, v));
  listenAsync(ctx, select('[data-edit]'), 'submit', async e => {
    const form = new FormData(e.target);
    const name = String(form.get('name')).trim();
    const moment = form.get('moment');
    if (!name || !Object.hasOwn(moments, moment)) throw new Error('Escribe un nombre y elige un momento.');
    await ctx.save(data => {
      const item = currentVoice(data, v);
      item.name = name;
      assignMoment(data.voices, item, moment);
    });
    await saved(ctx, 'Voz guardada.');
  });
  const fileInput = select('[data-file]');
  select('[data-replace]').onclick = () => fileInput.click();
  listenAsync(ctx, fileInput, 'change', async () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    const meta = await readAudio(file);
    if (!card.isConnected) return;
    if (v.hash === meta.hash) throw new Error('La voz ya contiene este mismo audio.');
    if (!confirm('¿Reemplazar el archivo de «' + v.name + '»? Se conservarán su nombre y momento.')) return;
    await ctx.editAudio(data => {
      const item = currentVoice(data, v);
      if (Object.values(data.voices).some(other => other.hash === meta.hash)) {
        throw new Error('Ese audio ya está en la biblioteca. Puedes asignarle el momento que necesites.');
      }
      Object.assign(item, meta);
    }, {hash: meta.hash, blob: file});
    await saved(ctx, 'Audio reemplazado.');
  });
  listenAsync(ctx, select('[data-delete]'), 'click', async () => {
    if (!confirm('¿Eliminar «' + v.name + '» y su archivo de este navegador? Comprueba que conservas el original.')) return;
    await ctx.editAudio(data => { currentVoice(data, v); delete data.voices[v.id]; for(const [id,a] of Object.entries(data.sequence?.assignments??{}))if(a.voiceId===v.id)data.sequence.assignments[id]={voiceId:null,inspection:null,configured:null,tested:null,note:'El audio asociado se retiró de este navegador. Conserva su original y vuelve a asociarlo cuando lo importes.'}; });
    await saved(ctx, 'Voz eliminada de este navegador.');
  });
}

function bindAlarm(ctx, root) {
  const form = root.querySelector('#voice-alarm');
  const testButton = root.querySelector('#voice-test');
  const displayed = alarmFingerprint(ctx.data);
  form.addEventListener('input', () => {
    testButton.disabled = true;
    root.querySelector('[data-test-info]').textContent = 'Guarda los cambios antes de registrar la prueba.';
  });
  listenAsync(ctx, form, 'submit', async () => {
    const values = new FormData(form);
    const days = values.getAll('day').map(Number);
    const times = dayNames.map((_, n) => values.get('time' + n));
    const voiceId = values.get('voice');
    if (times.some(value => !timePattern.test(value))) throw new Error('Revisa las siete horas de despertar.');
    await ctx.save(data => {
      rejectSession(data);
      if (alarmFingerprint(data) !== displayed) throw new Error('La configuración cambió en otra ventana. Vuelve a abrir Voces.');
      data.settings.wakeTimes = times;
      data.alarm.days = days;
      if (voiceId) {
        const voice = data.voices[voiceId];
        if (!voice) throw new Error('La voz seleccionada ya no está en la biblioteca.');
        assignMoment(data.voices, voice, 'wake');
      } else {
        const old = wakeVoice(data);
        if (old) old.moment = 'none';
      }
    });
    await saved(ctx, 'Configuración local guardada. Revisa las alarmas en Reloj del iPhone.');
  });
  listenAsync(ctx, testButton, 'click', async () => {
    if (!canConfirm(ctx.data)) return;
    if (!confirm('¿Has oído esta voz con la pantalla del iPhone bloqueada y comprobado en Reloj las horas y días que acabas de guardar?')) return;
    await ctx.save(data => {
      rejectSession(data);
      if (!canConfirm(data) || alarmFingerprint(data) !== displayed) throw new Error('La configuración cambió. Prueba el nuevo horario y tono.');
      data.alarm.confirmed = displayed;
    });
    await saved(ctx, 'Prueba registrada.');
  });
}

export function renderVoices(ctx) {
  stopAudio();
  const voices = Object.values(ctx.data.voices);
  const unique = new Map(voices.map(v => [v.hash, v.bytes]));
  const used = [...unique.values()].reduce((sum, n) => sum + n, 0);
  ctx.root.innerHTML = `<div class="page-head"><h1>Voces y alarma</h1><p class="muted">Tus grabaciones, avisos nativos y respaldo opcional del teléfono.</p></div>
    <div class="voices-layout"><section class="card voice-library">
      <div class="voice-section-title"><h2>Biblioteca de voces</h2><span class="voice-meta">${sizeLabel(used)} en audio</span></div>
      <p>Carga una grabación tuya. El archivo se guarda en este navegador. Límite de 20 MiB por audio.</p>
      <div class="voice-actions"><button type="button" class="btn primary" id="voice-import">Importar audio</button><button type="button" class="btn quiet" id="voice-stop">Detener audio</button></div><p class="voice-meta"><strong>Detener audio</strong> corta la voz de NEUROX. Para una pista de Música, usa <strong>Pausa</strong>. Los siguientes avisos se suspenden en Atajos.</p>
      <input type="file" id="voice-new-file" hidden accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac,.aac,.aiff,.opus">
      <p class="voice-meta" id="voice-process" role="status"></p>
      <div class="voice-list">${voices.length ? voices.map(voiceCard).join('') : '<p class="voice-empty">Todavía no has importado voces.</p>'}</div>
      <details class="voice-guide"><summary>Guion para grabar el despertar</summary><blockquote>${esc(ctx.data.settings.wakeScript)}</blockquote>
      <button type="button" class="btn quiet" id="voice-plan">Editar en el plan</button></details>
    </section><div class="voice-native-panels">${sequenceCard(ctx.data)}<details class="card voice-guide"><summary>Respaldo opcional en Reloj</summary>${alarmCard(ctx.data)}</details></div></div>`;
  const root = ctx.root;
  const input = root.querySelector('#voice-new-file');
  const importButton = root.querySelector('#voice-import');
  root.querySelector('#voice-plan').onclick = () => ctx.go('plan');
  importButton.onclick = () => input.click();
  root.querySelector('#voice-stop').onclick=()=>{stopAudio();ctx.flash('Audio de esta app detenido.');};
  listenAsync(ctx, input, 'change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    const status = root.querySelector('#voice-process');
    importButton.disabled = true;
    status.textContent = 'Comprobando el audio…';
    try {
      const meta = await readAudio(file);
      if (!input.isConnected) return;
      const id = crypto.randomUUID();
      const name = (file.name.replace(/\.[^.]+$/, '').trim() || 'Mi voz').slice(0, 100);
      await ctx.editAudio(data => {
        rejectSession(data);
        if (Object.values(data.voices).some(v => v.hash === meta.hash)) throw new Error('Este archivo ya está guardado en la biblioteca.');
        data.voices[id] = {id, name, moment: 'none', ...meta};
      }, {hash: meta.hash, blob: file});
      await saved(ctx, 'Voz importada. Puedes escucharla y elegir su momento.');
    } finally {
      status.textContent = '';
      importButton.disabled = false;
    }
  });
  root.querySelectorAll('[data-voice]').forEach(card => bindVoice(ctx, card, ctx.data.voices[card.dataset.voice]));
  bindAlarm(ctx, root);
  bindSequence(ctx,root);
}


// Los avisos nativos son configuración privada. Ninguna acción de este panel
// programa el teléfono ni confirma prácticas o respuestas de la agenda.
const sequenceId = /^[a-zA-Z0-9_-]{1,100}$/;
const plainSequence = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const finiteSeconds = (v, min=0) => Number.isFinite(v) && v >= min && v <= 3600;
export function initialSequence() { return {version:1,assignments:{}}; }
export function validNativeCues(cues) {
  if (cues === undefined) return true;
  if (!Array.isArray(cues) || cues.length > 30 || new Set(cues.map(c=>c?.id)).size !== cues.length) return false;
  return cues.every(c => plainSequence(c) && sequenceId.test(c.id) && typeof c.title==='string' && c.title.trim() && c.title.length<=160
    && typeof c.time==='string' && timePattern.test(c.time) && Array.isArray(c.days) && c.days.length>0 && c.days.length<=7
    && c.days.every(d=>Number.isInteger(d)&&d>=0&&d<=6) && new Set(c.days).size===c.days.length
    && typeof c.script==='string' && c.script.length<=6000 && ['wake','notice','closing'].includes(c.kind??'notice')
    && (c.maxDurationSeconds===undefined || finiteSeconds(c.maxDurationSeconds,1))
    && (c.constraints===undefined || plainSequence(c.constraints) && Object.entries(c.constraints).every(([key,v])=>
      ['maxSeconds','totalSeconds','leadSeconds','speechMaxSeconds','tailMinSeconds'].includes(key)&&finiteSeconds(v,key==='totalSeconds'||key==='speechMaxSeconds'?1:0)))
    && ((c.kind??'notice')!=='closing' || plainSequence(c.constraints) && ['totalSeconds','leadSeconds','speechMaxSeconds','tailMinSeconds'].every(k=>finiteSeconds(c.constraints[k],k==='totalSeconds'||k==='speechMaxSeconds'?1:0)) && c.constraints.leadSeconds+c.constraints.speechMaxSeconds+c.constraints.tailMinSeconds<=c.constraints.totalSeconds)
    && ((c.kind??'notice')!=='wake' || c.maxDurationSeconds!==undefined || c.constraints?.maxSeconds!==undefined));
}
function validSequenceStamp(stamp) {
  return stamp===null || (plainSequence(stamp) && Object.keys(stamp).length===2 && typeof stamp.fingerprint==='string'
    && stamp.fingerprint.length>0 && stamp.fingerprint.length<=12000 && Number.isSafeInteger(stamp.at) && stamp.at>0);
}
function validInspection(value) {
  if (value===null || value===undefined) return true;
  return plainSequence(value) && /^[0-9a-f]{64}$/.test(value.hash) && typeof value.fingerprint==='string' && value.fingerprint.length<=12000
    && Number.isSafeInteger(value.at) && value.at>0 && typeof value.valid==='boolean'
    && ['duration','leadingSilence','trailingSilence','activeStart','activeEnd','speechSpan'].every(k=>finiteSeconds(value[k]))
    && Array.isArray(value.issues) && value.issues.length<=20 && value.issues.every(s=>typeof s==='string'&&s.length<=1000)
    && (value.format===undefined || typeof value.format==='string'&&value.format.length<=100);
}
export function validSequence(sequence,voices) {
  if (!plainSequence(sequence) || sequence.version!==1 || Object.keys(sequence).some(k=>!['version','assignments'].includes(k))
      || !plainSequence(sequence.assignments) || Object.keys(sequence.assignments).length>100) return false;
  return Object.entries(sequence.assignments).every(([id,a])=>sequenceId.test(id) && plainSequence(a)
    && Object.keys(a).every(k=>['voiceId','inspection','configured','tested','note'].includes(k))
    && (a.voiceId===null || typeof a.voiceId==='string'&&sequenceId.test(a.voiceId)&&(!voices||Object.hasOwn(voices,a.voiceId)))
    && validInspection(a.inspection) && validSequenceStamp(a.configured??null) && validSequenceStamp(a.tested??null)
    && (a.note===undefined || typeof a.note==='string'&&a.note.length<=1000));
}
function cueList(data) { return data.settings.nativeCues??[]; }
function cueAssignment(data,id) { return data.sequence?.assignments?.[id]??{voiceId:null,inspection:null,configured:null,tested:null,note:''}; }
function cueConstraints(cue) { return {...(cue.constraints??{}),...(cue.maxDurationSeconds===undefined?{}:{maxSeconds:cue.maxDurationSeconds})}; }
export function sequenceFingerprint(data,cue) {
  const a=cueAssignment(data,cue.id),v=data.voices[a.voiceId];
  return JSON.stringify([cue.id,data.settings.zone,cue.time,[...cue.days].sort((a,b)=>a-b),cue.script,cue.kind??'notice',
    cueConstraints(cue),v?.id??null,v?.hash??null,v?.duration??null,v?.bytes??null]);
}
export function sequenceStatus(data,cue) {
  const a=cueAssignment(data,cue.id),voice=data.voices[a.voiceId],fingerprint=sequenceFingerprint(data,cue);
  if (!voice) return {state:'missing',label:'Pendiente de archivo',voice:null,prepared:false,configured:false,tested:false};
  const inspection=a.inspection,checked=inspection?.fingerprint===fingerprint && inspection.hash===voice.hash;
  const prepared=Boolean(checked&&inspection.valid);
  const configured=prepared&&a.configured?.fingerprint===fingerprint;
  const tested=configured&&a.tested?.fingerprint===fingerprint;
  return {state:tested?'tested':configured?'configured':prepared?'prepared':'unverified',
    label:tested?'Probado en iPhone bloqueado':configured?'Configurado por mí':prepared?'Preparado':'Archivo pendiente de verificar',
    voice,inspection:checked?inspection:null,prepared,configured,tested};
}

// Se analizan muestras PCM decodificadas; una duración correcta por sí sola no
// acredita los silencios. El umbral deja pasar únicamente silencio técnico tenue.
export function inspectDecodedAudio(buffer,constraints={}) {
  const issues=[],duration=buffer.duration,sampleRate=buffer.sampleRate,length=buffer.length;
  if (!Number.isFinite(duration)||duration<=0||!Number.isFinite(sampleRate)||sampleRate<=0||!Number.isSafeInteger(length)||length<=0)
    throw new Error('No hay audio PCM verificable.');
  const channels=Array.from({length:buffer.numberOfChannels},(_,n)=>buffer.getChannelData(n));
  if (!channels.length) throw new Error('No hay canales de audio.');
  let first=-1,last=-1;
  for(let i=0;i<length;i++){
    let active=false;
    for(const channel of channels)if(Math.abs(channel[i])>0.0001){active=true;break;}
    if(active){if(first<0)first=i;last=i;}
  }
  const activeStart=first<0?duration:first/sampleRate,activeEnd=last<0?duration:(last+1)/sampleRate;
  const leadingSilence=activeStart,trailingSilence=first<0?duration:Math.max(0,duration-activeEnd),speechSpan=first<0?0:activeEnd-activeStart;
  const tolerance=0.04;
  if(first<0)issues.push('No se detectó contenido audible; un archivo silencioso no sustituye a la grabación.');
  if(constraints.maxSeconds!==undefined&&duration>constraints.maxSeconds+tolerance)issues.push('La duración supera el margen de '+constraints.maxSeconds+' segundos. Necesita una grabación más breve.');
  if(constraints.totalSeconds!==undefined&&Math.abs(duration-constraints.totalSeconds)>tolerance)issues.push('El montaje debe durar '+constraints.totalSeconds+' segundos completos.');
  if(constraints.leadSeconds!==undefined&&Math.abs(leadingSilence-constraints.leadSeconds)>tolerance)issues.push('El inicio del contenido audible no coincide con los '+constraints.leadSeconds+' segundos de silencio inicial.');
  if(constraints.speechMaxSeconds!==undefined&&speechSpan>constraints.speechMaxSeconds+tolerance)issues.push('El tramo audible supera '+constraints.speechMaxSeconds+' segundos; usa una grabación más breve sin cortar palabras.');
  if(constraints.tailMinSeconds!==undefined&&trailingSilence+tolerance<constraints.tailMinSeconds)issues.push('Falta el silencio final mínimo de '+constraints.tailMinSeconds+' segundos.');
  return {duration,leadingSilence,trailingSilence,activeStart,activeEnd,speechSpan,valid:issues.length===0,issues};
}
async function inspectCue(ctx,cue,voice) {
  if(voice.duration>3600)throw new Error('El archivo es demasiado largo para un aviso; conserva el original y prepara una grabación breve.');
  stopAudio();
  const blob=await ctx.getBlob(voice.hash);
  if(!blob)throw new Error('Falta el archivo local de esta voz. Impórtalo por separado desde tu original.');
  const Audio=window.AudioContext||window.webkitAudioContext;
  if(!Audio)throw new Error('Este navegador no puede verificar las muestras del audio. La preparación queda pendiente.');
  const decoder=new Audio();let result;
  try{const buffer=await decoder.decodeAudioData(await blob.arrayBuffer());result=inspectDecodedAudio(buffer,cueConstraints(cue));}
  finally{await decoder.close();}
  const shown=sequenceFingerprint(ctx.data,cue);
  await ctx.save(data=>{
    rejectSession(data);
    const current=cueList(data).find(c=>c.id===cue.id);
    if(!current||sequenceFingerprint(data,current)!==shown)throw new Error('El aviso o el archivo cambió. Verifica la versión actual.');
    data.sequence??=initialSequence();
    const assignment=cueAssignment(data,cue.id);
    data.sequence.assignments[cue.id]={...assignment,inspection:{...result,hash:voice.hash,fingerprint:shown,at:Date.now(),format:blob.type||voice.fileName.split('.').pop()||'audio'},configured:null,tested:null};
  });
  await saved(ctx,result.valid?'Archivo preparado: duración y condiciones verificadas. Falta configurarlo y probarlo en el teléfono.':'Archivo revisado; corrige las incidencias antes de configurar el aviso.');
}
function nativeCueCard(data,cue) {
  const a=cueAssignment(data,cue.id),status=sequenceStatus(data,cue),v=status.voice;
  const options=Object.values(data.voices).map(voice=>'<option value="'+esc(voice.id)+'"'+(voice.id===a.voiceId?' selected':'')+'>'+esc(voice.name)+'</option>').join('');
  const constraints=cueConstraints(cue),spec=[];
  if(constraints.maxSeconds!==undefined)spec.push('Máximo '+constraints.maxSeconds+' s, con margen antes del aviso siguiente.');
  if(constraints.totalSeconds!==undefined)spec.push('Montaje '+constraints.totalSeconds+' s; silencio inicial '+constraints.leadSeconds+' s, voz de hasta '+constraints.speechMaxSeconds+' s y silencio al final.');
  return '<article class="sequence-entry" data-cue="'+esc(cue.id)+'"><div class="voice-line"><div><h3>'+esc(cue.time)+' · '+esc(cue.title)+'</h3><p class="voice-meta">'+cue.days.map(d=>dayNames[d]).join(', ')+' · '+esc(data.settings.zone)+'</p></div><span class="voice-state'+(status.tested?' is-confirmed':'')+'">'+esc(status.label)+'</span></div>'+
    '<form data-cue-assign><label class="field"><span>Archivo de este aviso</span><select name="voice"><option value="">Pendiente de archivo</option>'+options+'</select></label><button type="submit" class="btn quiet">Guardar asociación</button></form>'+
    (a.note?'<p class="voice-meta">'+esc(a.note)+'</p>':'')+
    (v?'<p class="voice-meta">'+esc(v.fileName)+' · '+durationLabel(v.duration)+' · '+sizeLabel(v.bytes)+'</p><div class="voice-actions"><button type="button" class="btn quiet" data-cue-play>Escuchar · app abierta</button><button type="button" class="btn quiet" data-cue-check>Verificar duración y silencios</button><button type="button" class="btn quiet" data-cue-download>Guardar archivo original</button></div><div class="voice-player" aria-live="polite"></div>':'')+
    '<p class="voice-meta">'+esc(spec.join(' '))+'</p>'+
    (status.inspection?'<p class="voice-meta">Verificado: '+durationLabel(status.inspection.duration)+'; silencio inicial '+status.inspection.leadingSilence.toFixed(2)+' s; tramo audible '+status.inspection.speechSpan.toFixed(2)+' s; silencio final '+status.inspection.trailingSilence.toFixed(2)+' s.</p>'+status.inspection.issues.map(issue=>'<p class="voice-issue">'+esc(issue)+'</p>').join(''):'')+
    '<details class="voice-guide"><summary>Texto para la grabación</summary><blockquote>'+esc(cue.script||'Añade el texto en tu configuración privada.')+'</blockquote></details>'+
    '<div class="sequence-stages"><p>Preparado: '+(status.prepared?'Sí':'Pendiente')+' · Configurado por mí: '+(status.configured?'Sí':'Pendiente')+' · Prueba bloqueado: '+(status.tested?'Sí':'Pendiente')+'</p><div class="voice-actions"><button type="button" class="btn quiet" data-cue-configured'+(!status.prepared?' disabled':'')+'>Registrar configuración en Atajos</button><button type="button" class="btn quiet" data-cue-tested'+(!status.configured?' disabled':'')+'>Registrar prueba en iPhone bloqueado</button><button type="button" class="btn quiet" data-cue-reset>Dejar configuración/prueba pendientes</button></div></div></article>';
}
function sequenceCard(data) {
  const cues = cueList(data);
  const cards = cues.length
    ? cues.map(cue => nativeCueCard(data, cue)).join('')
    : '<p class="voice-empty">Este plan aún no tiene avisos. Puedes importar tu plan desde Copias de seguridad.</p>';
  return `<section class="card sequence-card">
    <h2>Avisos nativos por hora</h2>
    <p>Para que las voces suenen con NEUROX cerrada, programa cada aviso en Atajos con una pista de Música.</p>
    <p class="voice-meta">El plan usa ${esc(data.settings.zone)}. Atajos sigue la hora local del iPhone. Revisa los horarios al viajar o cambiar el plan.</p>
    <details class="voice-guide">
      <summary>Configurar y probar en Atajos</summary>
      <ol>
        <li>Abre NEUROX antes de cargar voces. En <strong>Copias de seguridad</strong>, guarda el estado del iPhone. Si necesitas importar el plan, revisa primero las diferencias. El JSON puede reemplazar asociaciones y deja los audios fuera.</li>
        <li>Copia las voces a <strong>Archivos → En mi iPhone</strong>. Pulsa <strong>Importar audio</strong> una vez por archivo. Para cada aviso elige la voz, guarda la asociación y verifica la duración. Puedes usar una misma voz en varios horarios.</li>
        <li>Descarga también las pistas en <strong>Música</strong>. La playlist sirve para transferirlas. En Atajos usa <strong>Reproducir música</strong> con <strong>una pista exacta por aviso</strong>. Desactiva la repetición, la mezcla y, si aparece, la reproducción automática (∞). Comprueba que la cola termine con esa pista.</li>
        <li>En cada atajo elige <strong>Editar → Automatización → Hora del día</strong> y fija los días y la hora. Revisa <strong>Editar → Información → Privacidad</strong> para permitir la ejecución con el dispositivo bloqueado. Si ves <strong>Automatización → +</strong>, programa el horario desde allí. Elige la ejecución inmediata si está disponible.</li>
        <li>Ejecuta el atajo con el teléfono desbloqueado para conceder permisos. Luego prueba una hora cercana con NEUROX cerrada y el iPhone bloqueado. Escucha hasta el final y comprueba el silencio. En otro ensayo pulsa <strong>Pausa</strong> en la pantalla bloqueada. Comprueba que la voz se corte y el aviso siguiente empiece desde cero.</li>
      </ol>
      <p>Restablece las horas del plan. Registra cada configuración y prueba solo después de realizarla. Pausar una pista deja activos los próximos horarios. Para suspender uno, desactiva su automatización o retira el activador horario de ese atajo.</p>
      <p>Reloj es un respaldo opcional. Una alarma simultánea puede interferir con la voz. Prueba el volumen multimedia por separado.</p>
      <a href="https://support.apple.com/guide/shortcuts/add-automations-apdfbdbd7123/ios" target="_blank" rel="noopener noreferrer">Guía de Atajos de Apple ↗</a>
    </details>
    ${cards}
  </section>`;
}
function bindSequence(ctx,root) {
  const displayedCues=cueList(ctx.data);
  root.querySelectorAll('[data-cue]').forEach(card=>{
    const cue=displayedCues.find(c=>c.id===card.dataset.cue),shown=sequenceFingerprint(ctx.data,cue),status=sequenceStatus(ctx.data,cue);
    const latest=data=>{
      rejectSession(data);const now=cueList(data).find(c=>c.id===cue.id);
      if(!now||sequenceFingerprint(data,now)!==shown)throw new Error('El aviso cambió. Vuelve a abrir Voces para ver la versión actual.');
      data.sequence??=initialSequence();return now;
    };
    listenAsync(ctx,card.querySelector('[data-cue-assign]'),'submit',async e=>{
      const id=new FormData(e.target).get('voice');
      await ctx.save(data=>{latest(data);if(id&&!data.voices[id])throw new Error('La voz seleccionada ya no existe.');data.sequence.assignments[cue.id]={voiceId:id||null,inspection:null,configured:null,tested:null,note:''};});
      await saved(ctx,'Asociación guardada. La configuración y la prueba nativa siguen pendientes.');
    });
    const play=card.querySelector('[data-cue-play]');
    if(play){listenAsync(ctx,play,'click',()=>listenTo(ctx,status.voice,card.querySelector('.voice-player')));listenAsync(ctx,card.querySelector('[data-cue-check]'),'click',()=>inspectCue(ctx,cue,status.voice));listenAsync(ctx,card.querySelector('[data-cue-download]'),'click',()=>downloadVoice(ctx,status.voice));}
    for(const [selector,stage] of [['[data-cue-configured]','configured'],['[data-cue-tested]','tested']])listenAsync(ctx,card.querySelector(selector),'click',async()=>{
      const question = stage === 'configured'
        ? '¿Guardaste este horario en Atajos con una sola pista descargada de Música y ejecución automática?'
        : '¿Verificaste con el iPhone bloqueado el inicio, el final sin otra pista y la pausa de esta voz?';
      if(!confirm(question))return;
      await ctx.save(data=>{const current=latest(data),now=sequenceStatus(data,current);if(!now.prepared||(stage==='tested'&&!now.configured))throw new Error('Falta preparar el archivo o configurar el aviso.');const a=cueAssignment(data,cue.id);data.sequence.assignments[cue.id]={...a,[stage]:{fingerprint:shown,at:Date.now()},...(stage==='configured'?{tested:null}:{})};});
      await saved(ctx,stage==='configured'?'Configuración registrada por ti. Falta la prueba física.':'Prueba física registrada por ti para este aviso.');
    });
    listenAsync(ctx,card.querySelector('[data-cue-reset]'),'click',async()=>{await ctx.save(data=>{latest(data);const a=cueAssignment(data,cue.id);data.sequence.assignments[cue.id]={...a,configured:null,tested:null};});await saved(ctx,'Configuración y prueba marcadas pendientes. El archivo se conserva.');});
  });
}
