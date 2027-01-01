// Cloudflare Pages Function: /api/canyon-planes — how fast each plane in
// Canyon Flight (/apps/canyon/) flies and banks, where the owner has changed it.
// The defaults are in the game itself (danielslloyd/Canyon).
//
//   GET   public → { planes: { <plane>: { speed, roll } } }, changed planes only
//   POST  owner only: { plane, stats: { speed, roll } }, or stats null to go back
//         to the default. Sent by the sliders the game shows on drafts.lloyd.studio.
//
// Kept in D1 (SUGGESTIONS_DB, bound to both projects), so a change reaches
// every player without a commit or a deploy. Auth: functions/_owner.js.

import { authorized } from '../_owner.js';
import { readJson, reply } from '../_suggestions.js';

// The ends of the game's sliders. speed: x50 units/s. roll: degrees/s.
const LIMITS = { speed: [0.5, 10], roll: [40, 400] };

async function openTable(env) {
  const db = env.SUGGESTIONS_DB;
  await db
    .prepare('CREATE TABLE IF NOT EXISTS canyon_planes (plane TEXT PRIMARY KEY, speed REAL NOT NULL, roll REAL NOT NULL)')
    .run();
  return db;
}

export async function onRequestGet({ env }) {
  if (!env.SUGGESTIONS_DB) return reply({ planes: {} });
  const db = await openTable(env);
  const { results } = await db.prepare('SELECT plane, speed, roll FROM canyon_planes').all();
  const planes = Object.fromEntries(results.map(({ plane, speed, roll }) => [plane, { speed, roll }]));
  return reply({ planes });
}

export async function onRequestPost({ request, env }) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) return reply({ error: 'wrong origin' }, 403);
  if (!(await authorized(request, env))) return reply({ error: 'you are signed out. Reload the page.' }, 401);
  if (!env.SUGGESTIONS_DB) return reply({ error: 'SUGGESTIONS_DB is not bound to this project.' }, 503);
  const change = parseChange(await readJson(request));
  if (!change) return reply({ error: 'bad request' }, 400);
  const db = await openTable(env);
  const { plane, stats } = change;
  if (stats) {
    await db
      .prepare(
        `INSERT INTO canyon_planes (plane, speed, roll) VALUES (?1, ?2, ?3)
         ON CONFLICT (plane) DO UPDATE SET speed = excluded.speed, roll = excluded.roll`
      )
      .bind(plane, stats.speed, stats.roll)
      .run();
  } else {
    await db.prepare('DELETE FROM canyon_planes WHERE plane = ?1').bind(plane).run();
  }
  return reply({ ok: true });
}

// The request as { plane, stats }, or null if any of it is off.
export function parseChange(body) {
  const { plane, stats } = body ?? {};
  if (typeof plane !== 'string' || !/^[a-z][a-z0-9]{0,19}$/.test(plane)) return null;
  if (stats === null) return { plane, stats };
  const ok = Object.entries(LIMITS).every(([k, [lo, hi]]) => Number.isFinite(stats?.[k]) && stats[k] >= lo && stats[k] <= hi);
  return ok ? { plane, stats: { speed: stats.speed, roll: stats.roll } } : null;
}
