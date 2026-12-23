// Registro de partidas de Which Pokémon, también las que se abandonan.
// POST anota el inicio de una partida o una respuesta; GET devuelve un resumen sin datos de jugadores.
import { createHash } from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import { visit } from './_visita.js';

const POSTS_PER_MINUTE = 120;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const NAME = /^[\p{L}\p{N} .:'’♀♂-]{1,24}$/u;

const sql = neon(process.env.DATABASE_URL);
let ready;
const setup = () => ready ??= sql.transaction([
  sql`SELECT pg_advisory_xact_lock(727003)`,
  // El id es el mismo que el de whichpokemon_scores cuando el jugador guarda su puntuación.
  sql`CREATE TABLE IF NOT EXISTS whichpokemon_games (
    id uuid PRIMARY KEY,
    inicio timestamptz NOT NULL DEFAULT now(),
    generacion smallint NOT NULL CHECK (generacion BETWEEN 0 AND 9),
    version text NOT NULL,
    prueba boolean NOT NULL DEFAULT false)`,
  sql`CREATE TABLE IF NOT EXISTS whichpokemon_answers (
    game_id uuid NOT NULL REFERENCES whichpokemon_games(id) ON DELETE CASCADE,
    ronda integer NOT NULL CHECK (ronda BETWEEN 1 AND 100000),
    pokemon_id smallint NOT NULL,
    pokemon text NOT NULL,
    elegido text NOT NULL,
    resultado text NOT NULL CHECK (resultado IN ('acierto', 'otro', 'inventado')),
    momento timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (game_id, ronda))`,
  // Desde dónde y con qué se juega. No sale en el resumen público y se borra a los 25 meses.
  sql`CREATE TABLE IF NOT EXISTS whichpokemon_visitas (
    game_id uuid PRIMARY KEY REFERENCES whichpokemon_games(id) ON DELETE CASCADE,
    pais text, region text, ciudad text, zona_horaria text,
    navegador text NOT NULL, navegador_version smallint, sistema text NOT NULL, dispositivo text NOT NULL,
    idioma text, pantalla text, origen text, utm_source text, utm_medium text, utm_campaign text)`,
  sql`DELETE FROM whichpokemon_visitas v USING whichpokemon_games g
    WHERE g.id = v.game_id AND g.inicio < now() - interval '25 months'`,
  sql`CREATE TABLE IF NOT EXISTS post_limits (
    who text NOT NULL, minute timestamptz NOT NULL, n integer NOT NULL, PRIMARY KEY (who, minute))`,
  // Vistas para consultar en Neon. Tres fallos acaban la partida; las demás quedaron a medias o siguen en juego.
  sql`CREATE OR REPLACE VIEW whichpokemon_partidas AS
    SELECT g.id, g.inicio, max(a.momento) AS ultima_respuesta, g.generacion, g.version,
      count(*) FILTER (WHERE a.resultado = 'acierto')::int AS aciertos,
      count(*) FILTER (WHERE a.resultado <> 'acierto')::int AS fallos,
      count(*) FILTER (WHERE a.resultado <> 'acierto') >= 3 AS terminada, g.prueba
    FROM whichpokemon_games g LEFT JOIN whichpokemon_answers a ON a.game_id = g.id GROUP BY g.id`,
  sql`CREATE OR REPLACE VIEW whichpokemon_dificultad AS
    SELECT a.pokemon_id, max(a.pokemon) AS pokemon, count(*)::int AS veces,
      count(*) FILTER (WHERE a.resultado = 'acierto')::int AS aciertos,
      round(100.0 * count(*) FILTER (WHERE a.resultado = 'acierto') / count(*))::int AS porcentaje, g.prueba
    FROM whichpokemon_answers a JOIN whichpokemon_games g ON g.id = a.game_id GROUP BY a.pokemon_id, g.prueba`,
  sql`CREATE OR REPLACE VIEW whichpokemon_jugadores AS
    SELECT p.id, p.inicio, p.ultima_respuesta - p.inicio AS duracion, p.generacion, p.aciertos, p.terminada,
      v.pais, v.region, v.ciudad, v.zona_horaria, v.dispositivo, v.sistema, v.navegador, v.navegador_version,
      v.idioma, v.pantalla, coalesce(v.origen, 'directo') AS origen, v.utm_source, v.utm_medium, v.utm_campaign, p.prueba
    FROM whichpokemon_partidas p JOIN whichpokemon_visitas v ON v.game_id = p.id`,
]).catch(e => { ready = undefined; throw e; });

function problem(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return 'Se espera un objeto JSON';
  if (typeof b.id !== 'string' || !UUID.test(b.id)) return 'id no válido';
  if (!Number.isInteger(b.generacion) || b.generacion < 0 || b.generacion > 9) return 'generacion: de 0 a 9';
  if (typeof b.version !== 'string' || !/^\d{1,3}\.\d{1,3}$/.test(b.version)) return 'version no válida';
  if (b.visita !== undefined && (!b.visita || typeof b.visita !== 'object')) return 'visita no válida';
  const r = b.respuesta;
  if (r === undefined) return;
  if (!r || typeof r !== 'object') return 'respuesta no válida';
  if (!Number.isInteger(r.ronda) || r.ronda < 1 || r.ronda > 100000) return 'ronda no válida';
  if (!Number.isInteger(r.pokemon_id) || r.pokemon_id < 1 || r.pokemon_id > 9999) return 'pokemon_id no válido';
  if (![r.pokemon, r.elegido].every(n => typeof n === 'string' && NAME.test(n))) return 'nombre no válido';
  if (!['acierto', 'otro', 'inventado'].includes(r.resultado)) return 'resultado no válido';
}

// Se guarda un resumen irreversible de la conexión, nunca la IP, y solo durante una hora.
async function tooMany(req) {
  const ip = String(req.headers['x-real-ip'] || '');
  const who = createHash('sha256').update('whichpokemon-partidas' + process.env.DATABASE_URL + ip).digest('hex').slice(0, 32);
  const [{ n }] = await sql`
    INSERT INTO post_limits VALUES (${who}, date_trunc('minute', now()), 1)
    ON CONFLICT (who, minute) DO UPDATE SET n = post_limits.n + 1 RETURNING n`;
  if (n === 1) await sql`DELETE FROM post_limits WHERE minute < now() - interval '1 hour'`;
  return n > POSTS_PER_MINUTE;
}

async function summary(prueba) {
  const [[total], generaciones, dificiles, faciles] = await Promise.all([
    sql`SELECT count(*)::int AS partidas, count(*) FILTER (WHERE p.terminada)::int AS terminadas,
          count(*) FILTER (WHERE NOT p.terminada)::int AS sin_terminar, count(s.id)::int AS con_puntuacion_guardada,
          coalesce(sum(p.aciertos), 0)::int AS aciertos, coalesce(sum(p.fallos), 0)::int AS fallos
        FROM whichpokemon_partidas p LEFT JOIN whichpokemon_scores s ON s.id = p.id WHERE p.prueba = ${prueba}`,
    sql`SELECT generacion, count(*)::int AS partidas, round(avg(aciertos), 1)::float AS media_aciertos
        FROM whichpokemon_partidas WHERE prueba = ${prueba} GROUP BY generacion ORDER BY generacion`,
    sql`SELECT pokemon, veces, aciertos, porcentaje FROM whichpokemon_dificultad
        WHERE prueba = ${prueba} ORDER BY porcentaje, veces DESC, pokemon_id LIMIT 20`,
    sql`SELECT pokemon, veces, aciertos, porcentaje FROM whichpokemon_dificultad
        WHERE prueba = ${prueba} ORDER BY porcentaje DESC, veces DESC, pokemon_id LIMIT 20`,
  ]);
  return { ...total, generaciones, mas_dificiles: dificiles, mas_faciles: faciles };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const fail = (status, error) => res.status(status).json({ error });
  try {
    if (req.method === 'GET') {
      await setup();
      return res.status(200).json(await summary(req.query.prueba === '1'));
    }
    if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return fail(405, 'Método no permitido'); }
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return fail(415, 'Se espera application/json');
    let b;
    try { b = req.body; } catch { return fail(400, 'JSON no válido'); }
    const bad = problem(b);
    if (bad) return fail(400, bad);
    await setup();
    if (await tooMany(req)) return fail(429, 'Demasiados envíos, espera un minuto');
    // La partida se crea con el primer aviso que llegue, así que da igual el orden o que alguno se repita.
    const steps = [sql`
      INSERT INTO whichpokemon_games (id, generacion, version, prueba)
      VALUES (${b.id}, ${b.generacion}, ${b.version}, ${b.prueba === true}) ON CONFLICT (id) DO NOTHING`];
    if (b.visita) {
      const v = visit(req.headers, b.visita);
      steps.push(sql`
        INSERT INTO whichpokemon_visitas (game_id, pais, region, ciudad, zona_horaria, navegador, navegador_version, sistema, dispositivo,
          idioma, pantalla, origen, utm_source, utm_medium, utm_campaign)
        VALUES (${b.id}, ${v.pais}, ${v.region}, ${v.ciudad}, ${v.zona_horaria}, ${v.navegador}, ${v.version}, ${v.sistema}, ${v.dispositivo},
          ${v.idioma}, ${v.pantalla}, ${v.origen}, ${v.utm_source}, ${v.utm_medium}, ${v.utm_campaign})
        ON CONFLICT DO NOTHING`);
    }
    const r = b.respuesta;
    if (r) steps.push(sql`
      INSERT INTO whichpokemon_answers (game_id, ronda, pokemon_id, pokemon, elegido, resultado)
      VALUES (${b.id}, ${r.ronda}, ${r.pokemon_id}, ${r.pokemon}, ${r.elegido}, ${r.resultado}) ON CONFLICT DO NOTHING`);
    await sql.transaction(steps);
    // En las pruebas se devuelve lo guardado de esa misma partida, para poder comprobarlo.
    if (b.prueba === true && b.visita) {
      return res.status(200).json((await sql`SELECT * FROM whichpokemon_jugadores WHERE id = ${b.id} AND prueba`)[0] ?? {});
    }
    return res.status(204).end();
  } catch (e) {
    console.error(e);
    return fail(503, 'El registro no está disponible ahora mismo');
  }
}
