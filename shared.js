export const VERSION = '0.3.0';
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
}

const glyphs = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-14 5h3"/>',
  chart: '<path d="M3 4v16h18M8 15v-3m5 3V7m5 8v-5"/>',
  layers: '<path d="m3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  headphones: '<path d="M4 14v-3a8 8 0 0116 0v3"/><rect x="3" y="12" width="4" height="8" rx="2"/><rect x="17" y="12" width="4" height="8" rx="2"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9m-9 4h4"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  shield: '<path d="M12 3 4 6v6c0 5 5 8 8 10 3-2 8-5 8-10V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  play: '<path d="m7 4 13 8-13 8z"/>',
  pause: '<path d="M8 5v14m8-14v14" stroke-width="3"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  book: '<path d="M12 6c-3-2-6-2-10-1v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1Zm0 0v14"/>',
  activity: '<path d="M2 12h5l3-8 4 16 3-8h5"/>',
  moon: '<path d="M20.4 13a8.7 8.7 0 01-9.7-10A9 9 0 1020.4 13Z"/>',
  leaf: '<path d="M4 19c2-6 5-9 11-12M4 14C2 6 11 4 20 3c1 10-4 15-13 14"/>',
  'chevron-right': '<path d="m9 6 6 6-6 6"/>',
  'rotate-ccw':'<path d="M3 5v6h6M3 11a9 9 0 119 10"/>',
  sparkles: '<path d="m13 3 2.5 6.5L22 12l-6.5 2.5L13 21l-2.5-6.5L4 12l6.5-2.5zM4 3v4M2 5h4"/>',
  lightbulb: '<path d="M9 17v-1c0-2-4-4-4-8a7 7 0 0114 0c0 4-4 6-4 8v1zM9 20h6m-5 3h4"/>',
  'arrow-right':'<path d="M3 12h17m-6-6 6 6-6 6"/>',
  flag:'<path d="M5 22V3c5-4 8 4 15 0v11c-7 4-10-4-15 0"/>',
  copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V4H3v13h5"/>',
  bookmark:'<path d="M6 3h12v18l-6-4-6 4z"/>',
  download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  upload:'<path d="M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5"/>',
  globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
};
export function icon(name,size=20) {
  return '<svg class="icon" aria-hidden="true" width="'+Number(size)+'" height="'+Number(size)+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+(glyphs[name]||glyphs.layers)+'</svg>';
}
export function todayKey(zone, now=new Date()) {
  const pieces=new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const p=Object.fromEntries(pieces.map(x=>[x.type,x.value]));
  return p.year+'-'+p.month+'-'+p.day;
}
// UTC aquí representa una fecha civil abstracta, nunca la hora local de un instante.
export function dayShift(date, count) {
  const d=new Date(date+'T12:00:00Z');
  d.setUTCDate(d.getUTCDate()+count);
  return d.toISOString().slice(0,10);
}
export function weekDay(date) {return new Date(date+'T12:00:00Z').getUTCDay();}
