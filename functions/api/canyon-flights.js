// Cloudflare Pages Function: /api/canyon-flights — the scores and ghosts of the
// canyon of the day in Canyon Flight (/apps/canyon/, danielslloyd/Canyon).
//
//   GET  ?day&canyon&plane&rules → { race: [...], score: [...] }: the best flight of
//        each player, ten at most, as { id, name, finished, time, distance, score }
//   GET  ?track=<id>             → { name, time, track }: one flight, for its ghost
//   POST { day, canyon, plane, rules, player, name, time, track } → { id, time,
//        finished, distance, score, raceRank, scoreRank }
//   POST { remove: <id> }        owner only, on drafts.lloyd.studio
//
// A track holds ten samples a second and one at the very end, 14 bytes each, little
// endian, in base64:
//   int16 x / 0.05, int16 y / 0.01, uint16 distance (-z) / 0.5, int16 heading, climb
//   and bank in 1e-4 rad, int8 stick sideways and int8 stick up, both -100 to 100
// Time, distance and score are worked out from it here, and flights faster than the
// plane are refused, so a made-up score takes a made-up flight.
//
// rules: "<revision>-<course length>-<speed>-<bank rate>-t<speed loss in turns>-c<in climbs>". Flights under different
// rules are never compared, so retuning a plane starts a new list.
//
// Kept in D1 (SUGGESTIONS_DB). player is a random id from the browser and is never
// sent out. Network addresses are dropped after a day, tracks after 60.

import { authorized } from '../_owner.js';
import { ipKey, readJson, reply } from '../_suggestions.js';

const DAY = 24 * 60 * 60 * 1000;
const PER_IP_HOUR = 90;
const PER_IP_DAY = 400;
const ALL_PER_DAY = 3000;
const KEEP_TRACKS = 60 * DAY;
const SAMPLE = 14; // bytes
const HZ = 10;
const MAX_SECONDS = 180;
const WATER_LEVEL = 2.5; // these two as in the game
const SCORE_RATE = 250;

async function openTable(env) {
  const db = env.SUGGESTIONS_DB;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS canyon_flights (
      id INTEGER PRIMARY KEY AUTOINCREMENT, created_at INTEGER NOT NULL,
      day TEXT NOT NULL, canyon TEXT NOT NULL, plane TEXT NOT NULL, rules TEXT NOT NULL,
      player TEXT NOT NULL, name TEXT NOT NULL, ip_key TEXT NOT NULL,
      finished INTEGER NOT NULL, time REAL NOT NULL, distance REAL NOT NULL, score REAL NOT NULL,
      track TEXT NOT NULL)`),
    db.prepare('CREATE INDEX IF NOT EXISTS canyon_flights_board ON canyon_flights (day, canyon, plane, rules)'),
    db.prepare('CREATE INDEX IF NOT EXISTS canyon_flights_time ON canyon_flights (created_at)'),
  ]);
  return db;
}

// Finishers by time, then the others by how far they got.
const RACE = 'finished DESC, CASE WHEN finished THEN time ELSE -distance END, id';
const SCORE = 'score DESC, id';
const boardQuery = (order) => `SELECT id, name, finished, time, distance, score, player FROM (
    SELECT *, ROW_NUMBER() OVER (PARTITION BY player ORDER BY ${order}) AS nth FROM canyon_flights
    WHERE day = ?1 AND canyon = ?2 AND plane = ?3 AND rules = ?4)
  WHERE nth = 1 ORDER BY ${order}`;

export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  if (!env.SUGGESTIONS_DB) return reply({ error: 'no scores here.' }, 503);
  if (q.has('track')) {
    const id = Number(q.get('track'));
    if (!Number.isSafeInteger(id)) return reply({ error: 'bad request' }, 400);
    const db = await openTable(env);
    const row = await db.prepare("SELECT name, time, track FROM canyon_flights WHERE id = ?1 AND track != ''").bind(id).first();
    return row ? reply(row) : reply({ error: 'not found' }, 404);
  }
  const board = parseBoard(Object.fromEntries(q));
  if (!board) return reply({ error: 'bad request' }, 400);
  const db = await openTable(env);
  const list = async (order) => {
    const { results } = await db.prepare(`${boardQuery(order)} LIMIT 10`).bind(...board).all();
    return results.map(({ player, ...row }) => ({ ...row, finished: !!row.finished }));
  };
  return reply({ race: await list(RACE), score: await list(SCORE) });
}

export async function onRequestPost({ request, env }) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) return reply({ error: 'wrong origin' }, 403);
  if (!env.SUGGESTIONS_DB) return reply({ error: 'no scores here.' }, 503);
  const body = await readJson(request, 50000);
  if (!body) return reply({ error: 'bad request' }, 400);

  if (body.remove !== undefined) {
    if (!(await authorized(request, env))) return reply({ error: 'you are signed out. Reload the page.' }, 401);
    if (!Number.isSafeInteger(body.remove)) return reply({ error: 'bad request' }, 400);
    const db = await openTable(env);
    await db.prepare('DELETE FROM canyon_flights WHERE id = ?1').bind(body.remove).run();
    return reply({ ok: true });
  }

  const now = Date.now();
  const board = parseBoard(body);
  const name = cleanName(body.name);
  if (!board || !/^[0-9a-f-]{36}$/.test(body.player)) return reply({ error: 'bad request' }, 400);
  if (!name) return reply({ error: 'Please pick a name of letters and numbers.' }, 400);
  // A flight begun just before midnight still counts for the day it began.
  if (board[0] !== newYorkDay(now) && board[0] !== newYorkDay(now - 10 * 60 * 1000)) {
    return reply({ error: "That day's canyon is closed." }, 409);
  }
  const flight = judge(body.track, body.time, body.rules);
  if (!flight) return reply({ error: 'that flight does not add up.' }, 400);

  const db = await openTable(env);
  const ip = ipKey(request.headers.get('CF-Connecting-IP') || 'unknown');
  await db.batch([
    db.prepare("UPDATE canyon_flights SET ip_key = '' WHERE created_at < ?1 AND ip_key != ''").bind(now - DAY),
    db.prepare("UPDATE canyon_flights SET track = '' WHERE created_at < ?1 AND track != ''").bind(now - KEEP_TRACKS),
  ]);
  // Checked and written in one statement, so parallel posts can't slip past.
  const saved = await db
    .prepare(
      `INSERT INTO canyon_flights (created_at, day, canyon, plane, rules, player, name, ip_key, finished, time, distance, score, track)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13
       WHERE (SELECT COUNT(*) FROM canyon_flights WHERE ip_key = ?8 AND created_at > ?14) < ?16
         AND (SELECT COUNT(*) FROM canyon_flights WHERE ip_key = ?8 AND created_at > ?15) < ?17
         AND (SELECT COUNT(*) FROM canyon_flights WHERE created_at > ?15) < ?18`
    )
    .bind(now, ...board, body.player, name, ip, flight.finished ? 1 : 0, flight.time, flight.distance, flight.score, body.track,
      now - 60 * 60 * 1000, now - DAY, PER_IP_HOUR, PER_IP_DAY, ALL_PER_DAY)
    .run();
  if (!saved.meta.changes) return reply({ error: 'Too many flights for now. Please try later.' }, 429);

  const rank = async (order) => {
    const { results } = await db.prepare(`SELECT player FROM (${boardQuery(order)})`).bind(...board).all();
    return results.findIndex((r) => r.player === body.player) + 1;
  };
  return reply({ id: saved.meta.last_row_id, ...flight, raceRank: await rank(RACE), scoreRank: await rank(SCORE) });
}

// [day, canyon, plane, rules], or null if any of it is off.
export function parseBoard({ day, canyon, plane, rules }) {
  const ok = /^\d{4}-\d\d-\d\d$/.test(day) && /^[a-z]{1,20}$/.test(canyon)
    && /^[a-z][a-z0-9]{0,19}$/.test(plane) && /^\d{1,3}-\d{4,5}-\d{1,2}(\.\d)?-\d{2,3}-t\d(\.\d)?-c\d(\.\d)?$/.test(rules);
  return ok ? [day, canyon, plane, rules] : null;
}

export function cleanName(name) {
  if (typeof name !== 'string') return '';
  return name.normalize('NFC').replace(/[^\p{L}\p{N} ._'-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16);
}

export function newYorkDay(time) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(new Date(time)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

// What the track says the flight came to, or null if no plane could have flown it.
export function judge(track, time, rules) {
  if (typeof track !== 'string' || !Number.isFinite(time) || time <= 0 || time > MAX_SECONDS) return null;
  let bytes;
  try {
    bytes = Uint8Array.from(atob(track), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
  const n = bytes.length / SAMPLE;
  if (!Number.isInteger(n) || n < 2) return null;
  const last = time - (n - 2) / HZ; // seconds from the sample before to the final one
  if (last < -0.001 || last > 1 / HZ + 0.001) return null;

  const [, course, speed] = rules.split('-').map(Number);
  const climbLoss = Number(rules.split('-c')[1]);
  if (speed > 10 || course > 32000 || climbLoss > 2) return null;
  const view = new DataView(bytes.buffer);
  const at = (i) => ({
    x: view.getInt16(i * SAMPLE, true) * 0.05,
    y: view.getInt16(i * SAMPLE + 2, true) * 0.01,
    d: view.getUint16(i * SAMPLE + 4, true) * 0.5,
  });
  let p = at(0);
  if (p.d > 1) return null;
  let score = 0;
  // A dive turns height into speed: 0.8 per unit (CLIMB_DRAG) from 135 down to the water.
  const top = speed * 50 * 1.05 + climbLoss * 0.8 * 130;
  for (let i = 1; i < n; i++) {
    const q = at(i);
    const dt = i === n - 1 ? Math.max(0, last) : 1 / HZ;
    if (q.y < WATER_LEVEL - 1 || q.y > 160) return null;
    if (Math.hypot(q.x - p.x, q.y - p.y, q.d - p.d) > top * dt + 1.5) return null;
    score += (dt * SCORE_RATE) / Math.max(2, (p.y + q.y) / 2 - WATER_LEVEL);
    p = q;
  }
  const finished = p.d >= course - 0.5;
  return { finished, time: Math.round(time * 1000) / 1000, distance: Math.min(p.d, course), score: Math.round(score) };
}
