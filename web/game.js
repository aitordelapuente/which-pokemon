{
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const CELL = 320, COLS = 5, PER = 25, LIVES = 3, ABC = " ABCDEFGHIJKLMNÑOPQRSTUVWXYZ";
const TYPES = {normal:["Normal","#77756a"],fire:["Fuego","#cf4a12"],water:["Agua","#2f6fd0"],electric:["Eléctrico","#927000"],grass:["Planta","#3b8130"],ice:["Hielo","#247f8c"],fighting:["Lucha","#b32a24"],poison:["Veneno","#8f3c96"],ground:["Tierra","#94692a"],flying:["Volador","#6464c4"],psychic:["Psíquico","#d02c62"],bug:["Bicho","#6b7a0e"],rock:["Roca","#857030"],ghost:["Fantasma","#5f4a86"],dragon:["Dragón","#5a30d8"],dark:["Siniestro","#54433a"],steel:["Acero","#62627c"],fairy:["Hada","#bd4b7c"]};
const STATS = ["PS", "Ataque", "Defensa", "At. especial", "Def. especial", "Velocidad"];
const type = t => TYPES[t] ?? [t, "#666"];
const panel = $("panel"), num = n => n.toLocaleString("es-ES");

// Generaciones de la Pokédex nacional; 0 son todas. FACE es la silueta de la portada.
const REGIONS = ["", "Kanto", "Johto", "Hoenn", "Sinnoh", "Teselia", "Kalos", "Alola", "Galar", "Paldea"];
const FACE = [25, 25, 155, 384, 448, 571, 658, 778, 887, 1007];
let gen = 0;
try { gen = +localStorage.getItem("wp-gen") || 0; } catch {}
if (!REGIONS[gen]) gen = 0;
const pool = () => gen ? mons.filter(m => m.gen === gen) : mons;

let mons, byId, fake, next = null, saving = false;
// Todo el estado de la partida: cada pantalla se dibuja a partir de aquí.
let S = { view: "title", hits: 0, lives: LIVES, seen: [], round: null, picked: null, ini: [0, 0, 0], slot: 0, entry: null, saved: null };

/* ---------- imágenes ---------- */
const sheets = {};
const sheet = n => sheets[n] ??= new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => { delete sheets[n]; no(Error("imagen")); }; i.src = `data/sheet-${n}.webp`; });
async function draw(cv, id, dark) {
  const at = byId[id].at, key = cv.dataset.key = id + (dark ? "s" : "c"), c = cv.getContext("2d");
  c.clearRect(0, 0, cv.width, cv.height);
  let img;
  try { img = await sheet(Math.floor(at / PER)); }
  catch { if (cv === $("art") && cv.dataset.key === key) { c.font = "28px Rubik,sans-serif"; c.textAlign = "center"; c.fillText("No se pudo cargar la imagen", cv.width / 2, cv.height / 2); } return; }
  if (cv.dataset.key !== key) return;
  c.globalCompositeOperation = "source-over";
  c.clearRect(0, 0, cv.width, cv.height);
  c.drawImage(img, at % COLS * CELL, Math.floor(at % PER / COLS) * CELL, CELL, CELL, 0, 0, cv.width, cv.height);
  if (dark) { c.globalCompositeOperation = "source-in"; c.fillStyle = "#20131a"; c.fillRect(0, 0, cv.width, cv.height); c.globalCompositeOperation = "source-over"; }
}

/* ---------- sonido ---------- */
let audio, music, muted = false;
try { muted = localStorage.getItem("wp-muted") === "1"; } catch {}
function beep(notes, wave = "square", vol = .05) {
  if (muted) return;
  try {
    audio ??= new AudioContext(); audio.resume();
    notes.forEach(([f, d], i) => {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * .09;
      o.type = wave; o.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + d);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + d);
    });
  } catch {}
}
// La música arranca con la primera partida: el navegador no deja sonar nada antes de un clic.
function playMusic() {
  if (muted) return music?.stop();
  try { audio ??= new AudioContext(); audio.resume(); (music ??= musicPlayer(audio)).start(); } catch {}
}
document.addEventListener("visibilitychange", () => { if (music) document.hidden ? music.stop() : playMusic(); });
const showMute = () => {
  $("mute").setAttribute("aria-pressed", !muted);
  $("mute").innerHTML = `<svg viewBox="0 0 12 10" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true"><path d="M0 3h2V2h1V1h1V0h1v10H4V9H3V8H2V7H0z"/><path d="${muted ? "M7 3h1v1h1v1h1V4h1V3h1v1h-1v1h-1v1h1v1h1v1h-1V7h-1V6H9v1H8v1H7V7h1V6h1V5H8V4H7z" : "M7 3h1v4H7zM9 1h1v8H9z"}"/></svg>`;
};
const toggleMute = () => { muted = !muted; showMute(); if (muted || S.view !== "title") playMusic(); try { localStorage.setItem("wp-muted", muted ? "1" : "0"); } catch {} };
$("mute").onclick = e => { e.currentTarget.blur(); toggleMute(); }; // sin foco, para que el espacio siga siendo "siguiente"
showMute();

/* ---------- puntuaciones: {id, aciertos, timestamp, nombre} ---------- */
// Tabla compartida en /api/whichpokemon. Donde no existe ese servicio (en local), se guardan en el navegador.
const API = "/api/whichpokemon";
async function api(body) {
  const q = body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" };
  const r = await fetch(API + (!body && TEST ? "?prueba=1" : ""), { ...q, signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw Error(r.status);
  const d = await r.json(); if (!Array.isArray(d.scores)) throw Error("formato");
  return d.scores;
}
const remote = location.hostname.endsWith("mcbridge.pro");
// Con ?prueba en la dirección, todo se guarda marcado como prueba y no cuenta.
const TEST = new URLSearchParams(location.search).has("prueba");
// Cada partida se registra desde que empieza y con cada respuesta. Si falla, el juego sigue igual.
async function track(respuesta, visita) {
  if (!remote) return;
  const body = JSON.stringify({ id: S.id, generacion: S.gen, version: $("version").textContent.slice(1), respuesta, visita, prueba: TEST });
  for (const wait of [1500, 6000, 0]) {
    try {
      const r = await fetch(API + "-partidas", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true });
      if (r.ok || r.status === 400) return;
    } catch {}
    if (wait) await new Promise(ok => setTimeout(ok, wait));
  }
}
// Datos de uso de la partida. No se guarda nada en el navegador ni se reconoce a quien vuelve.
function visit() {
  const q = new URLSearchParams(location.search), utm = k => q.get(k) || undefined;
  let origen;
  try { origen = new URL(document.referrer).hostname; } catch {}
  return { idioma: navigator.language, pantalla: `${screen.width}x${screen.height}`, tactil: navigator.maxTouchPoints > 1, origen,
    utm_source: utm("utm_source"), utm_medium: utm("utm_medium"), utm_campaign: utm("utm_campaign") };
}
const local = () => { try { return JSON.parse(localStorage.getItem("wp-scores")) || []; } catch { return []; } };
const store = remote ? { top: () => api(), add: s => api({ id: s.id, aciertos: s.aciertos, nombre: s.nombre, generacion: s.generacion, prueba: TEST }) } : {
  top: async () => local(),
  add: async s => localStorage.setItem("wp-scores", JSON.stringify([...local().filter(x => x.id !== s.id), s]))
};

async function board(box) {
  box.innerHTML = `<li class="none">Cargando puntuaciones…</li>`;
  try {
    const all = await store.top();
    if (!box.isConnected) return;
    all.sort((a, b) => b.aciertos - a.aciertos || new Date(a.timestamp) - new Date(b.timestamp));
    box.innerHTML = all.slice(0, 10).map((s, i) => `<li class="${s.id === S.saved ? "mine" : ""}"><span class="rank">${i + 1}</span><span class="rank">${esc(s.nombre || "---")}</span><small>${esc(new Date(s.timestamp).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" }))}, ${s.generacion ? "gen. " + esc(s.generacion) : "todas"}</small><span class="rank">${esc(s.aciertos)}</span></li>`).join("") || `<li class="none">Aún no hay puntuaciones. La primera puede ser tuya.</li>`;
    if (!remote) box.insertAdjacentHTML("beforeend", `<li class="none"><small>Se guardan solo en este navegador.</small></li>`);
  } catch { if (box.isConnected) box.innerHTML = `<li class="none">No se han podido leer las puntuaciones.</li>`; }
}

/* ---------- partida ---------- */
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function makeRound() {
  const all = pool();
  if (S.seen.length >= all.length) S.seen = [];
  const seen = new Set(S.seen), m = pick(all.filter(p => !seen.has(p.id)));
  const others = all.filter(p => p.id !== m.id && p.name !== m.name), kin = others.filter(p => p.types[0] === m.types[0]);
  const decoy = pick(kin.length && Math.random() < .6 ? kin : others);
  const words = n => n.includes(" "), a = fake(words(m.name), []), b = fake(words(decoy.name), [a]);
  sheet(Math.floor(m.at / PER)).catch(() => {});
  return { id: m.id, opts: shuffle([{ n: m.name, k: "ok" }, { n: decoy.name, k: "real" }, { n: a, k: "fake" }, { n: b, k: "fake" }]) };
}
function start() { Object.assign(S, { id: crypto.randomUUID(), gen, n: 0, view: "play", hits: 0, lives: LIVES, seen: [], ini: [0, 0, 0], slot: 0, entry: null, saved: null }); next = null; beep([[330, .1], [440, .1], [660, .2]]); playMusic(); track(undefined, visit()); deal(); }
function deal() { S.round = next ?? makeRound(); next = null; S.picked = null; S.seen.push(S.round.id); S.view = "play"; render(); }
function answer(i) {
  if (S.view !== "play" || !S.round.opts[i]) return;
  S.picked = i; S.view = "facts";
  if (S.round.opts[i].k === "ok") { S.hits++; beep([[523, .12], [659, .12], [784, .12], [1047, .4]], "square", .1); } else { S.lives--; beep([[196, .2], [156, .2], [117, .2], [78, .6]], "sawtooth", .16); }
  const o = S.round.opts[i];
  track({ ronda: ++S.n, pokemon_id: S.round.id, pokemon: byId[S.round.id].name, elegido: o.n, resultado: { ok: "acierto", real: "otro", fake: "inventado" }[o.k] });
  if (S.lives) next = makeRound();
  render();
}
// Tras el último fallo se pasa solo a las letras.
const END_WAIT = 10;
let ending;
function countdown() {
  clearInterval(ending);
  if (S.view !== "facts" || S.lives) return;
  const until = Date.now() + END_WAIT * 1000;
  ending = setInterval(() => {
    const left = Math.ceil((until - Date.now()) / 1000);
    if (left > 0) $("left").textContent = left; else go();
  }, 200);
}
const go = () => { if (S.lives) deal(); else { S.view = "over"; render(); } };
async function save() {
  if (saving) return;
  saving = true; $("save").disabled = true; $("save").textContent = "Guardando…";
  // El id es el de la partida, así que un reintento no duplica la puntuación.
  S.entry = { id: S.id, aciertos: S.hits, timestamp: S.entry?.timestamp ?? new Date().toISOString(), generacion: S.gen, nombre: S.ini.map(i => ABC[i]).join("").trim() };
  try { await store.add(S.entry); S.saved = S.entry.id; S.view = "scores"; render(); beep([[784, .1], [988, .1], [1175, .25]]); }
  catch { $("save").disabled = false; $("save").textContent = "Reintentar"; $("err").textContent = "No se ha podido guardar. Prueba otra vez."; }
  finally { saving = false; }
}
function spin(slot, d) { S.slot = slot; S.ini[slot] = (S.ini[slot] + d + ABC.length) % ABC.length; beep([[440, .05]]); letters(); }
function letters() { panel.querySelectorAll(".ini>div").forEach((d, i) => { d.classList.toggle("on", i === S.slot); d.querySelector("b").textContent = ABC[S.ini[i]].trim() || "_"; }); }

/* ---------- pantallas ---------- */
// Condiciones de evolución: vienen en inglés; los nombres de ataques y objetos raros se dejan igual.
const ES = [[/, (or level up near|in Gen \d).*$/i, ""], [/^after Fairy-type.*/i, "con amistad alta y un ataque de tipo Hada"], [/, in Legends: Arceus$/i, " (Leyendas: Arceus)"], [/ in Legends: Arceus/i, " en Leyendas: Arceus"],
  [/or level up with max Beauty/i, "o con belleza máxima"], [/\bor Level\b/i, "o nivel"], [/\bLevel\b/i, "nivel"], [/use (Water|Fire|Thunder|Leaf|Moon|Sun|Ice|Shiny|Dusk|Dawn) Stone/i, (_, x) => "con Piedra " + { water: "Agua", fire: "Fuego", thunder: "Trueno", leaf: "Hoja", moon: "Lunar", sun: "Solar", ice: "Hielo", shiny: "Día", dusk: "Noche", dawn: "Alba" }[x.toLowerCase()]],
  [/^use (.+?) (\d+) times/i, "usando $1 $2 veces"], [/^use /i, "con "], [/^trade holding /i, "intercambio con "], [/^trade with /i, "intercambio por "], [/^trade/i, "intercambio"], [/^hold /i, "llevando "], [/high friendship/i, "amistad alta"],
  [/^after (.+) learned/i, "al aprender $1"], [/random based on personality/i, "al azar"], [/Daytime/i, "de día"], [/Nighttime/i, "de noche"], [/\bFemale\b/i, "hembra"], [/\bMale\b/i, "macho"], [/in grass/i, "en hierba"], [/under a full moon/i, "con luna llena"],
  [/^with (.+) in party/i, "con $1 en el equipo"], [/outside /i, "fuera de "], [/^near /i, "cerca de "], [/achieve (\d+) critical hits in one battle/i, "$1 golpes críticos en un combate"], [/receive (\d+) recoil damage in battle/i, "$1 de daño de retroceso"], [/ in (Strong|Agile) Style/i, (_, x) => ` con estilo ${x === "Strong" ? "fuerte" : "rápido"}`], [/, or in Tower.*/i, ""], [/Attack ([<>=]) Defense/, "Ataque $1 Defensa"]];
const cond = c => { for (const [a, b] of ES) c = c.replace(a, b); return esc(c && c[0].toUpperCase() + c.slice(1)); };
function facts(m) {
  const evo = m.evo.length ? [[0, m.evo[0][0], ""], ...m.evo] : [], total = m.stats.reduce((a, b) => a + b);
  return `<div class="top"><h2>${esc(m.name)}</h2>${m.types.map(t => `<span class="type" style="--c:${type(t)[1]}">${esc(type(t)[0])}</span>`).join("")}</div>
  <p>N.º ${m.id}, generación ${m.gen}. Mide ${num(m.height)} m y pesa ${num(m.weight)} kg.${m.abilities.length ? ` Habilidades: ${esc(m.abilities.join(", "))}.` : ""}</p>
  <div><h3>Fuerza total: ${total}</h3>${m.stats.map((v, i) => `<div class="stat"><span>${STATS[i]}</span><b>${v}</b><i style="--w:${Math.min(100, v / 1.8)}%"></i></div>`).join("")}</div>
  <div><h3>Evolución</h3><div class="evo">${evo.map(([from, id, c], i) => byId[id] ? `<div class="${id === m.id ? "me" : ""}"><canvas width="92" height="92" data-id="${id}"></canvas><span>${esc(byId[id].name)}<small>${i ? cond(c) + (from !== evo[i - 1][1] && byId[from] && from !== evo[0][1] ? ` (desde ${esc(byId[from].name)})` : "") : "Forma inicial"}</small></span></div>` : "").join("") || "No evoluciona."}</div></div>
  ${m.moves.length ? `<div><h3>Ataques más fuertes</h3><div class="atk">${m.moves.map(([n, t, , p]) => `<div style="--c:${type(t)[1]}"><span title="${esc(type(t)[0])}"></span>${esc(n)}<b>${p || "–"}</b></div>`).join("")}</div></div>` : ""}`;
}
const BACK = `<a class="back" href="/">Volver a Play</a>`; // la portada de play.mcbridge.pro
// Avisos comunes de play.mcbridge.pro. Con OWN_NOTICE en false se quita el aviso propio del juego y quedan solo los enlaces.
const OWN_NOTICE = true;
const LEGAL = `<p class="note">Al jugar se guardan estadísticas de uso, sin identificarte.${OWN_NOTICE ? ` <button class="alt" id="privacy">Qué se guarda</button>` : ""}</p><nav class="legal" aria-label="Avisos legales"><a href="/privacidad#whichpokemon">Privacidad</a><a href="/aviso-legal">Aviso legal</a></nav>`;
const VIEWS = {
  title: () => `<h2>Adivina el Pokémon por su silueta</h2><p class="lead">De los cuatro nombres, dos son reales y dos inventados. Solo uno es el correcto. Tienes 3 vidas.</p><fieldset class="gens"><legend>Generación</legend>${REGIONS.map((r, i) => `<label><input type="radio" name="gen" id="gen-${i}" value="${i}"${i === gen ? " checked" : ""}><span>${i || "Todas"}</span></label>`).join("")}<p id="region"></p></fieldset><button class="start" id="go">Empezar</button>${BACK}<h2 class="sub">Mejores puntuaciones</h2><ol class="scores" id="top"></ol>${LEGAL}`,
  privacy: () => `<h2>Qué se guarda</h2><div class="card"><p>Con cada partida se guardan tus respuestas y, para saber cómo se usa el juego, estos datos:</p><ul><li>País, región y ciudad aproximados, según tu conexión. No usamos el GPS.</li><li>Navegador, sistema, tipo de dispositivo, tamaño de pantalla e idioma.</li><li>La web desde la que llegas.</li></ul><p>No usamos cookies, no guardamos tu dirección IP y no sabemos si ya habías jugado. Estos datos se borran a los 25 meses. Si firmas, tus tres letras salen en la tabla de puntuaciones.</p></div><button class="start" id="home">Volver</button>`,
  play: () => `<h2>¿Qué Pokémon es?</h2>${S.round.opts.map((o, i) => `<button class="opt" data-i="${i}"><span class="key">${i + 1}</span>${esc(o.n)}</button>`).join("")}`,
  facts: () => {
    const o = S.round.opts, p = o[S.picked], ok = p.k === "ok";
    return `<div class="result"><p class="verdict ${ok ? "ok" : "bad"}"><b>${ok ? "¡Acierto!" : "¡Fallo!"}</b>${ok ? "" : `${esc(p.n)} ${p.k === "fake" ? "no existe" : "es otro Pokémon"}`}</p>${S.lives ? `<button class="start" id="go" aria-label="Siguiente" title="Siguiente (espacio)"><svg viewBox="0 0 11 9" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true"><path d="M0 3h6V0h1v1h1v1h1v1h1v1h1v1h-1v1H9v1H8v1H7v1H6V6H0z"/></svg></button>` : ""}</div><div class="card">${facts(byId[S.round.id])}</div>`;
  },
  over: () => `<h2>Fin de la partida</h2><p class="lead">${S.hits === 1 ? "1 acierto" : S.hits + " aciertos"}. Pon tus tres letras, o déjalas vacías.</p><div class="ini">${[0, 1, 2].map(i => `<div><button data-s="${i}" data-d="1" aria-label="Letra ${i + 1}: siguiente">▲</button><b></b><button data-s="${i}" data-d="-1" aria-label="Letra ${i + 1}: anterior">▼</button></div>`).join("")}</div><button class="start" id="save">Guardar</button><p class="note" id="err" role="alert"></p>${BACK}`,
  scores: () => `<h2>Mejores puntuaciones</h2><button class="start" id="go">Jugar otra vez</button><button class="alt" id="home">Cambiar de generación</button>${BACK}<ol class="scores" id="top"></ol>`
};
function region() { const n = pool().length; $("region").textContent = `${gen ? `${REGIONS[gen]}, ` : ""}${num(n)} Pokémon`; }
panel.onchange = e => {
  if (e.target.name !== "gen") return;
  gen = +e.target.value; region(); draw($("art"), FACE[gen], true);
  try { localStorage.setItem("wp-gen", gen); } catch {}
};
function render() {
  const v = S.view, art = $("art"), cover = v === "title" || v === "privacy", hidden = cover || v === "play";
  panel.innerHTML = VIEWS[v]();
  $("end").innerHTML = v === "facts" && !S.lives ? `<button class="start" id="go">Fin de la partida <span id="left" aria-hidden="true">${END_WAIT}</span></button>` : "";
  countdown();
  $("hud").hidden = cover;
  $("hits").textContent = S.hits;
  $("lives").innerHTML = [0, 1, 2].map(i => `<i class="${i < S.lives ? "" : "lost"}"></i>`).join("");
  $("lives").setAttribute("aria-label", `Vidas: ${S.lives}`);
  const good = S.picked != null && S.round?.opts[S.picked].k === "ok";
  $("screen").className = document.body.className = v === "facts" ? (good ? "ok" : "bad") : "";
  const id = cover ? FACE[gen] : S.round.id;
  draw(art, byId[id] ? id : mons[0].id, hidden);
  art.setAttribute("aria-label", hidden ? "Silueta de un Pokémon" : byId[id].name);
  art.classList.toggle("pop", v === "facts");
  panel.querySelectorAll("canvas[data-id]").forEach(c => draw(c, +c.dataset.id));
  if ($("top")) board($("top"));
  if (v === "over") letters();
  if (v === "title") region();
  scrollTo(0, 0);
}
document.querySelector("main").onclick = e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.i) answer(+b.dataset.i);
  else if (b.dataset.s) spin(+b.dataset.s, +b.dataset.d);
  else if (b.id === "save") save();
  else if (b.id === "privacy") { S.view = "privacy"; render(); }
  else if (b.id === "home") { S.view = "title"; render(); }
  else if (b.id === "go") S.view === "facts" ? go() : start();
};
addEventListener("keydown", e => {
  if (!mons || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key, onButton = e.target.closest?.("button,a");
  if (k.toLowerCase() === "m" && S.view !== "over" && !e.repeat) return toggleMute(); // al firmar, la M es una letra
  if (S.view === "play" && /^[1-4]$/.test(k)) return answer(k - 1);
  if (S.view === "over") {
    const i = k.length === 1 ? ABC.indexOf(k.toUpperCase()) : -1;
    if (k === " " && onButton) return;
    if (i >= 0) { S.ini[S.slot] = i; S.slot = Math.min(2, S.slot + 1); letters(); }
    else if (k === "Backspace") { if (!S.ini[S.slot] && S.slot) S.slot--; S.ini[S.slot] = 0; letters(); }
    else if (k === "ArrowUp") spin(S.slot, 1);
    else if (k === "ArrowDown") spin(S.slot, -1);
    else if (k === "ArrowLeft") { S.slot = Math.max(0, S.slot - 1); letters(); }
    else if (k === "ArrowRight") { S.slot = Math.min(2, S.slot + 1); letters(); }
    else if (k === "Enter" && !onButton && !e.repeat) save();
    else return;
    return e.preventDefault();
  }
  if (k === " " && S.view === "facts" && !onButton) { e.preventDefault(); if (!e.repeat) go(); return; }
  if (k === "Enter" && !onButton && !e.repeat && S.view !== "play") $("go")?.click();
});

/* ---------- carga ---------- */
async function boot() {
  try {
    const r = await fetch("data/pokemon.json"); if (!r.ok) throw Error(r.status);
    const rd = r.body.getReader(), parts = []; let n = 0;
    for (let x; !(x = await rd.read()).done;) { parts.push(x.value); n += x.value.length; $("load").textContent = `Cargando Pokémon… ${Math.round(n / 1024)} KB`; }
    mons = JSON.parse(await new Blob(parts).text());
  } catch { $("load").textContent = "No se han podido cargar los Pokémon. Recarga la página."; return; }
  mons.forEach((m, i) => m.at = i);
  byId = Object.fromEntries(mons.map(m => [m.id, m]));
  fake = nameMaker(mons.map(m => m.name));
  render();
}
boot();
}
