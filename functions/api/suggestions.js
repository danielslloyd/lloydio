// Cloudflare Pages Function: POST /api/suggestions — owner-only inbox for the
// public suggestion box (src/scripts/suggestions.js on /inbox).
//
//   { action: 'list', handled? }     new suggestions, or the last 200 handled
//   { action: 'set', id, status }    status: new | added | done | dismissed
//   { action: 'delete', id }         erase one for good (name, IP and all)
//   { action: 'label', device, label }  name a device; '' clears it
//
// Adding the book itself goes through /api/books. Auth: functions/_owner.js.
// Environment (owner Pages project): SUGGESTIONS_DB — the same D1 database as
// the public project.

import { authorized } from '../_owner.js';
import { openDb, reply, readJson } from '../_suggestions.js';

export async function onRequestPost({ request, env }) {
  if (!(await authorized(request, env))) return reply({ error: 'unauthorized' }, 401);
  const body = await readJson(request);
  if (!body) return reply({ error: 'invalid JSON' }, 400);
  if (!env.SUGGESTIONS_DB) return reply({ ok: true, configured: false, suggestions: [] });

  try {
    const db = await openDb(env);
    if (body.action === 'list') {
      const { results } = await db
        .prepare(
          `SELECT s.id, s.created_at, s.name, s.kind, s.book, s.note, s.ip, s.device_id, s.status,
                  COALESCE(d.label, '') AS label
           FROM suggestions s LEFT JOIN devices d ON d.id = s.device_id
           WHERE ${body.handled === true ? "s.status <> 'new'" : "s.status = 'new'"}
           ORDER BY s.created_at DESC LIMIT 200`
        )
        .all();
      return reply({ ok: true, configured: true, suggestions: results });
    }

    if (body.action === 'label') {
      const device = typeof body.device === 'string' ? body.device : '';
      const label = typeof body.label === 'string' ? body.label.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
      if (!/^[0-9a-f-]{36}$/.test(device)) return reply({ error: 'bad device' }, 400);
      await (label
        ? db
            .prepare('INSERT INTO devices (id, label) VALUES (?1, ?2) ON CONFLICT (id) DO UPDATE SET label = ?2')
            .bind(device, label)
        : db.prepare('DELETE FROM devices WHERE id = ?1').bind(device)
      ).run();
      return reply({ ok: true, label });
    }

    if (!Number.isInteger(body.id)) return reply({ error: 'bad id' }, 400);
    let res;
    if (body.action === 'set' && ['new', 'added', 'done', 'dismissed'].includes(body.status)) {
      res = await db.prepare('UPDATE suggestions SET status = ?2 WHERE id = ?1').bind(body.id, body.status).run();
    } else if (body.action === 'delete') {
      res = await db.prepare('DELETE FROM suggestions WHERE id = ?1').bind(body.id).run();
    } else {
      return reply({ error: 'unknown action' }, 400);
    }
    return res.meta.changes ? reply({ ok: true }) : reply({ error: 'not found' }, 404);
  } catch (e) {
    return reply({ error: String(e.message || e) }, 500);
  }
}
