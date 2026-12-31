// Storage for the public suggestion box (D1 binding SUGGESTIONS_DB).
//
// Suggestions carry names, IPs and device ids, and this repo is public, so they
// live only in D1 — never in a commit, commit message or build output.

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS suggestions (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     created_at INTEGER NOT NULL,
     name TEXT NOT NULL,
     book TEXT NOT NULL,
     note TEXT NOT NULL DEFAULT '',
     ip TEXT NOT NULL,
     ip_key TEXT NOT NULL,
     device_id TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'new'
   )`,
  'CREATE INDEX IF NOT EXISTS suggestions_ip ON suggestions (ip_key, created_at)',
  'CREATE INDEX IF NOT EXISTS suggestions_time ON suggestions (created_at)',
  'CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, label TEXT NOT NULL)',
];

// Creates the tables on first use, so setup is just "make an empty database".
let ready = false;
export async function openDb(env) {
  const db = env.SUGGESTIONS_DB;
  if (!ready) {
    await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
    // Added after the box went live as books only; older rows are all books.
    // (`book` holds the main text whatever the kind.)
    try {
      await db.prepare("ALTER TABLE suggestions ADD COLUMN kind TEXT NOT NULL DEFAULT 'book'").run();
    } catch (e) {
      if (!/duplicate column/i.test(String(e.message))) throw e;
    }
    ready = true;
  }
  return db;
}

// No CORS headers on purpose: these endpoints are same-origin only.
export function reply(obj, status = 200, headers = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });
}

// Parses a small JSON object body; null if it isn't one. Requiring the JSON
// content type makes browsers preflight (and so block) cross-site posts.
export async function readJson(request, max = 16384) {
  if (!/^application\/json\b/i.test(request.headers.get('Content-Type') || '')) return null;
  try {
    const text = await request.text();
    const body = text.length <= max ? JSON.parse(text) : null;
    return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

// What the rate limit counts by: the IPv4 address, or an IPv6 /64 (one home or
// phone can use any address inside its /64).
export function ipKey(ip) {
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? [] : Array(Math.max(0, 8 - left.length - right.length)).fill('0');
  return [...left, ...zeros, ...right].slice(0, 4).map((h) => h.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}
