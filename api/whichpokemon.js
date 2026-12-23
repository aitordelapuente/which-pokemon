// Récords de Which Pokémon. GET lista los mejores; POST guarda uno.
// Convive con api/scores.js (Run Johnny Run) y usa la misma base de datos Neon.
import { createHash } from 'node:crypto';
import { neon } from '@neondatabase/serverless';

const POSTS_PER_MINUTE = 10;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const sql = neon(process.env.DATABASE_URL);
let ready;
// "prueba" marca los registros de comprobación, que nunca salen en la tabla del juego.
const setup = () => ready ??= sql.transaction([
  sql`SELECT pg_advisory_xact_lock(727002)`,
  sql`CREATE TABLE IF NOT EXISTS whichpokemon_scores (
    id uuid PRIMARY KEY,
    aciertos integer NOT NULL CHECK (aciertos BETWEEN 0 AND 100000),
    "timestamp" timestamptz NOT NULL DEFAULT now(),
    nombre text NOT NULL DEFAULT '' CHECK (nombre ~ '^[A-ZÑ ]{0,3}$'),
    prueba boolean NOT NULL DEFAULT false)`,
  // Generación jugada, de 1 a 9; 0 son todas.
  sql`ALTER TABLE whichpokemon_scores ADD COLUMN IF NOT EXISTS generacion smallint NOT NULL DEFAULT 0 CHECK (generacion BETWEEN 0 AND 9)`,
  sql`CREATE INDEX IF NOT EXISTS whichpokemon_top ON whichpokemon_scores (prueba, aciertos DESC, "timestamp")`,
  sql`CREATE TABLE IF NOT EXISTS post_limits (
    who text NOT NULL, minute timestamptz NOT NULL, n integer NOT NULL, PRIMARY KEY (who, minute))`,
]).catch(e => { ready = undefined; throw e; });

const top = async prueba => (await sql`
  SELECT id, aciertos, "timestamp", nombre, generacion FROM whichpokemon_scores
  WHERE prueba = ${prueba} ORDER BY aciertos DESC, "timestamp" LIMIT 10`)
  .map(r => ({ ...r, timestamp: new Date(r.timestamp).toISOString() }));

function problem(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return 'Se espera un objeto JSON';
  if (typeof b.id !== 'string' || !UUID.test(b.id)) return 'id no válido';
  if (!Number.isInteger(b.aciertos) || b.aciertos < 0 || b.aciertos > 100000) return 'aciertos no válido';
  if (typeof b.nombre !== 'string' || !/^[A-ZÑ ]{0,3}$/.test(b.nombre)) return 'nombre: hasta 3 letras, o vacío';
  if (b.generacion !== undefined && (!Number.isInteger(b.generacion) || b.generacion < 0 || b.generacion > 9)) return 'generacion: de 0 a 9';
}

// Se guarda un resumen irreversible de la conexión, nunca la IP, y solo durante una hora.
async function tooMany(req) {
  const ip = String(req.headers['x-real-ip'] || '');
  const who = createHash('sha256').update('whichpokemon' + process.env.DATABASE_URL + ip).digest('hex').slice(0, 32);
  const [{ n }] = await sql`
    INSERT INTO post_limits VALUES (${who}, date_trunc('minute', now()), 1)
    ON CONFLICT (who, minute) DO UPDATE SET n = post_limits.n + 1 RETURNING n`;
  if (n === 1) await sql`DELETE FROM post_limits WHERE minute < now() - interval '1 hour'`;
  return n > POSTS_PER_MINUTE;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const fail = (status, error) => res.status(status).json({ error });
  try {
    if (req.method === 'GET') {
      await setup();
      return res.status(200).json({ scores: await top(req.query.prueba === '1') });
    }
    if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return fail(405, 'Método no permitido'); }
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return fail(415, 'Se espera application/json');
    let b;
    try { b = req.body; } catch { return fail(400, 'JSON no válido'); }
    const bad = problem(b);
    if (bad) return fail(400, bad);
    await setup();
    if (await tooMany(req)) return fail(429, 'Demasiados envíos, espera un minuto');
    const prueba = b.prueba === true;
    // Repetir el envío de una misma partida no la duplica.
    const added = await sql`
      INSERT INTO whichpokemon_scores (id, aciertos, nombre, generacion, prueba)
      VALUES (${b.id}, ${b.aciertos}, ${b.nombre.trim()}, ${b.generacion ?? 0}, ${prueba})
      ON CONFLICT (id) DO NOTHING RETURNING id`;
    return res.status(added.length ? 201 : 200).json({ scores: await top(prueba) });
  } catch (e) {
    console.error(e);
    return fail(503, 'Los récords no están disponibles ahora mismo');
  }
}
