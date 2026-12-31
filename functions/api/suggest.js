// Cloudflare Pages Function: /api/suggest — the public suggestion box
// (src/components/SuggestBox.astro). What it asks for depends on the page.
//
//   GET  → { enabled, siteKey }; the button stays hidden until enabled
//   POST { kind, name, book, note, token, extra } → saves one suggestion to D1
//
// Nothing here is published: the owner reviews suggestions on /inbox
// (functions/api/suggestions.js).
//
// Environment (public Pages project):
//   SUGGESTIONS_DB       — D1 database binding (tables are created on first use)
//   TURNSTILE_SITE_KEY   — Cloudflare Turnstile widget's site key
//   TURNSTILE_SECRET_KEY — its secret key

import { openDb, reply, readJson, ipKey } from '../_suggestions.js';
import { SUGGEST_KINDS } from '../../src/data/suggest-kinds.js';

const COOKIE = 'lloydio_device';
const COOKIE_AGE = 400 * 24 * 60 * 60; // the longest browsers allow
const HOUR = 60 * 60 * 1000;
const PER_IP_HOUR = 10;
const PER_IP_DAY = 30;
const ALL_PER_DAY = 300;

const enabled = (env) => Boolean(env.SUGGESTIONS_DB && env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY);

export function onRequestGet({ env }) {
  const on = enabled(env);
  return reply({ enabled: on, siteKey: on ? env.TURNSTILE_SITE_KEY : undefined }, 200, {
    'Cache-Control': 'public, max-age=300',
  });
}

export async function onRequestPost({ request, env }) {
  if (!enabled(env)) return reply({ error: 'Suggestions are not open yet.' }, 503);

  const body = await readJson(request);
  if (!body) return reply({ error: 'Bad request.' }, 400);
  // Trap field: invisible to people, so only a bot fills it in.
  if (body.extra) return reply({ error: 'Could not send that.' }, 400);

  const name = line(body.name);
  const book = text(body.book); // the main text, whatever the kind
  const note = text(body.note);
  // Pages cached from before kinds existed send none; they only took books.
  const kind = body.kind === undefined ? 'book' : body.kind;
  if (!SUGGEST_KINDS.some((k) => k.kind === kind)) return reply({ error: 'Bad request.' }, 400);
  if (!name) return reply({ error: 'Please add your name.' }, 400);
  if (!book) return reply({ error: 'Please add your suggestion.' }, 400);
  if (name.length > 80 || book.length > 2000 || note.length > 2000) {
    return reply({ error: 'That is too long.' }, 400);
  }

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const check = await verifyTurnstile(env, body.token, ip);
  if (check === 'failed') return reply({ error: 'The spam check failed. Please try again.' }, 403);
  if (check === 'down') return reply({ error: 'The spam check is unavailable. Please try later.' }, 503);

  const device = readDevice(request) || crypto.randomUUID();
  try {
    const db = await openDb(env);
    const now = Date.now();
    const key = ipKey(ip);
    // Checked and written in one statement, so parallel posts can't slip past.
    const res = await db
      .prepare(
        `INSERT INTO suggestions (created_at, name, book, note, ip, ip_key, device_id, kind)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?13
         WHERE (SELECT COUNT(*) FROM suggestions WHERE ip_key = ?6 AND created_at > ?8) < ?10
           AND (SELECT COUNT(*) FROM suggestions WHERE ip_key = ?6 AND created_at > ?9) < ?11
           AND (SELECT COUNT(*) FROM suggestions WHERE created_at > ?9) < ?12`
      )
      .bind(now, name, book, note, ip, key, device, now - HOUR, now - 24 * HOUR, PER_IP_HOUR, PER_IP_DAY, ALL_PER_DAY, kind)
      .run();
    if (!res.meta.changes) return reply({ error: 'Too many suggestions for now. Please try later.' }, 429);
  } catch (e) {
    console.error('suggest: save failed', e);
    return reply({ error: 'Could not save that. Please try later.' }, 500);
  }

  return reply({ ok: true }, 200, {
    'Set-Cookie': `${COOKIE}=${device}; Max-Age=${COOKIE_AGE}; Path=/api/suggest; HttpOnly; Secure; SameSite=Lax`,
  });
}

const text = (v) => (typeof v === 'string' ? v.trim() : '');
const line = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

function readDevice(request) {
  const m = (request.headers.get('Cookie') || '').match(
    /(?:^|;\s*)lloydio_device=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:;|$)/
  );
  return m ? m[1] : null;
}

// 'ok' | 'failed' | 'down'
async function verifyTurnstile(env, token, ip) {
  if (typeof token !== 'string' || !token || token.length > 2048) return 'failed';
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: env.TURNSTILE_SECRET_KEY, response: token, remoteip: ip }),
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json();
    if (data.success === true) return 'ok';
    // A wrong secret is our problem, not the visitor's; make it findable.
    console.warn('suggest: turnstile', data['error-codes']);
    return 'failed';
  } catch {
    return 'down';
  }
}
