// Cloudflare Pages Function: POST /api/childrens-books
//
// Owner-only. Saves one children's book's state from /books/childrens in owner
// mode: { id, status, rating } or { id, owned }. It goes to
// src/data/childrens-status.json, keyed by the book's id, one line per book;
// a book with nothing to say (to-read, not owned) has no line.
// Auth and environment: functions/_owner.js.
import { CORS, json, authorized, githubGetFile, githubPutFile } from '../_owner.js';

const FILE = 'src/data/childrens-status.json';
const EDITIONS = ['book', 'audiobook'];

export async function onRequestOptions() {
  return new Response(null, { headers: CORS });
}

export async function onRequestPost({ request, env }) {
  if (!(await authorized(request, env))) return json({ error: 'unauthorized' }, 401);
  let change;
  try {
    change = parseChange(await request.json());
  } catch {
    return json({ error: 'invalid JSON' }, 400);
  }
  if (!change) return json({ error: 'bad request' }, 400);
  try {
    const { text, sha } = await githubGetFile(env, FILE);
    const next = applyChange(text, change);
    if (next !== text) await githubPutFile(env, FILE, next, sha, `books: update children's ${change.id}`);
    return json({ ok: true });
  } catch (e) {
    return json({ error: String(e.message || e) }, 502);
  }
}

// The request as { id, set }, or null if any of it is off.
export function parseChange(body) {
  const { id, status, rating, owned } = body ?? {};
  if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9-]{0,99}$/.test(id)) return null;
  if (owned !== undefined) {
    if (!Array.isArray(owned) || !owned.every((e) => EDITIONS.includes(e))) return null;
    return { id, set: { owned: owned.length ? EDITIONS.filter((e) => owned.includes(e)) : undefined } };
  }
  if (status === 'to-read') return { id, set: { status: undefined, rating: undefined } };
  if (status !== 'finished') return null;
  if (rating != null && !(Number.isInteger(rating) && rating >= 1 && rating <= 5)) return null;
  return { id, set: { status, rating: rating ?? undefined } };
}

export function applyChange(text, { id, set }) {
  const all = new Map(Object.entries(JSON.parse(text)));
  // Through JSON to drop the undefined fields.
  const entry = JSON.parse(JSON.stringify({ ...all.get(id), ...set }));
  if (Object.keys(entry).length) all.set(id, entry);
  else all.delete(id);
  const lines = [...all].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
  return lines.length ? `{\n${lines.join(',\n')}\n}\n` : '{}\n';
}
