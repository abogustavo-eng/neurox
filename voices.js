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
      <p>Reloj conserva el tono que elijas hasta que lo cambies allí. La web reproduce voces al tocarlas; con el iPhone bloqueado, la app cerrada o el Mac en reposo, usa Reloj para despertar.</p>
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
    await ctx.editAudio(data => { currentVoice(data, v); delete data.voices[v.id]; });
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
  ctx.root.innerHTML = `<div class="page-head"><h1>Voces y alarma</h1><p class="muted">Tus grabaciones y la configuración de Reloj del iPhone.</p></div>
    <div class="voices-layout"><section class="card voice-library">
      <div class="voice-section-title"><h2>Biblioteca de voces</h2><span class="voice-meta">${sizeLabel(used)} en audio</span></div>
      <p>Carga una grabación tuya. El archivo se guarda en este navegador. Límite de 20 MiB por audio.</p>
      <button type="button" class="btn primary" id="voice-import">Importar audio</button>
      <input type="file" id="voice-new-file" hidden accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac,.aac,.aiff,.opus">
      <p class="voice-meta" id="voice-process" role="status"></p>
      <div class="voice-list">${voices.length ? voices.map(voiceCard).join('') : '<p class="voice-empty">Todavía no has importado voces.</p>'}</div>
      <details class="voice-guide"><summary>Guion para grabar el despertar</summary><blockquote>${esc(ctx.data.settings.wakeScript)}</blockquote>
      <button type="button" class="btn quiet" id="voice-plan">Editar en el plan</button></details>
    </section>${alarmCard(ctx.data)}</div>`;
  const root = ctx.root;
  const input = root.querySelector('#voice-new-file');
  const importButton = root.querySelector('#voice-import');
  root.querySelector('#voice-plan').onclick = () => ctx.go('plan');
  importButton.onclick = () => input.click();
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
}
