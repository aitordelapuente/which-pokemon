// De dónde y con qué se juega. El guion bajo del nombre evita que Vercel lo publique como servicio.
// La ubicación es la aproximada que Vercel deduce de la conexión; la IP y las coordenadas no se guardan.

const BROWSERS = [
  ['Edge', /\bEdg(?:e|A|iOS)?\/(\d+)/], ['Opera', /\b(?:OPR|OPT|OPiOS)\/(\d+)/], ['Samsung Internet', /SamsungBrowser\/(\d+)/],
  ['Firefox', /\b(?:Firefox|FxiOS)\/(\d+)/], ['Instagram', /Instagram (\d+)/], ['Facebook', /\bFBAV\/(\d+)/], ['TikTok', /\b(?:musical_ly|BytedanceWebview|TikTok)\D*(\d+)?/],
  ['Aplicación de Google', /\bGSA\/(\d+)/], ['Chrome', /\b(?:Chrome|CriOS)\/(\d+)/], ['Safari', /Version\/(\d+)[\d.]* (?:Mobile\/\w+ )?Safari/],
];
const SYSTEMS = [
  ['iPadOS', /iPad/], ['iOS', /iPhone|iPod/], ['Android', /Android/], ['Windows', /Windows/], ['macOS', /Macintosh/], ['ChromeOS', /CrOS/], ['Linux', /Linux/],
];
const BOT = /bot\b|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|curl|python|node/i;

export function client(headers, touch) {
  const ua = String(headers['user-agent'] || '').slice(0, 1000);
  let [navegador, version] = ['Otro', null];
  for (const [name, re] of BROWSERS) { const m = re.exec(ua); if (m) { [navegador, version] = [name, m[1] ? +m[1] : null]; break; } }
  if (navegador === 'Chrome' && /"Brave"/.test(headers['sec-ch-ua'] || '')) navegador = 'Brave';
  let sistema = SYSTEMS.find(([, re]) => re.test(ua))?.[0] ?? 'Otro';
  if (sistema === 'macOS' && touch) sistema = 'iPadOS'; // el iPad se presenta como un Mac, pero ningún Mac tiene pantalla táctil
  const tablet = sistema === 'iPadOS' || (sistema === 'Android' && !/Mobile/.test(ua));
  const dispositivo = BOT.test(ua) ? 'robot' : tablet ? 'tableta' : sistema === 'iOS' || /Mobile/.test(ua) ? 'móvil' : 'ordenador';
  return { navegador, version: version > 9999 ? null : version, sistema, dispositivo };
}

const text = (v, max) => typeof v === 'string' && v.trim() ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) || null : null;
const match = (v, re) => typeof v === 'string' && re.test(v) ? v : null;

// v es lo que envía el juego. Un dato raro se queda vacío: nunca impide registrar la partida.
export function visit(headers, v) {
  let ciudad = headers['x-vercel-ip-city'];
  try { ciudad = decodeURIComponent(ciudad ?? ''); } catch {}
  return {
    pais: match(headers['x-vercel-ip-country'], /^[A-Z]{2}$/),
    region: match(headers['x-vercel-ip-country-region'], /^[A-Z0-9]{1,3}$/),
    ciudad: text(ciudad, 80),
    zona_horaria: text(headers['x-vercel-ip-timezone'], 60),
    ...client(headers, v.tactil === true),
    idioma: match(v.idioma, /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8}){0,3}$/),
    pantalla: match(v.pantalla, /^\d{2,5}x\d{2,5}$/),
    origen: match(v.origen, /^[a-z0-9.-]{1,100}$/),
    utm_source: text(v.utm_source, 60), utm_medium: text(v.utm_medium, 60), utm_campaign: text(v.utm_campaign, 60),
  };
}
