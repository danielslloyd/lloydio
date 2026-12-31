// Cloudflare Pages Function: /api/feedback — the owner's feedback box
// (public/feedback.js). Setup and details: docs/FEEDBACK.md.
//
//   POST { note, page, title, view, screenshot? }  owner only. Starts the
//        "Drafts feedback box" scheduled task, which opens a thread in the
//        Lloydio project with the note. → { ok, url }
//   GET  ?shot=<key>  one screenshot, for the Claude working on that note. It
//        can't sign in, so the long random key is the only way in, and it
//        stops working after a week.
//
// Notes are not stored here. Screenshots can show owner-only pages, so they
// live only in D1: never in this (public) repo.
//
// Environment:
//   FEEDBACK_TOKEN — owner project, Secret: the scheduled task's API token
//   SUGGESTIONS_DB — both projects: D1 database, for screenshots

import { authorized } from '../_owner.js';
import { reply } from '../_suggestions.js';
import { APPS, REPOS } from '../../src/data/apps.js';

const FIRE_URL = 'https://api.anthropic.com/v1/claude_code/routines/trig_01KeWPckPeJgFgPDdFauJyyV/fire';
// Behind no login, unlike the drafts host.
const SHOT_URL = 'https://lloyd.studio/api/feedback?shot=';
const SHOT_DAYS = 7;
const MAX_BODY = 1_500_000; // D1 rows hold up to 2 MB
const JPEG = /^data:image\/jpeg;base64,(\/9j\/[A-Za-z0-9+/]+={0,2})$/;

const SELF_HOSTED = new Map(
  APPS.filter((a) => /^https:\/\/[\w-]+\.lloyd\.studio$/.test(a.href || '')).map((a) => [a.href, a.title])
);

async function shots(env) {
  const db = env.SUGGESTIONS_DB;
  await db
    .prepare('CREATE TABLE IF NOT EXISTS feedback_shots (key TEXT PRIMARY KEY, created_at INTEGER NOT NULL, jpeg TEXT NOT NULL)')
    .run();
  await db.prepare('DELETE FROM feedback_shots WHERE created_at < ?1').bind(Date.now() - SHOT_DAYS * 864e5).run();
  return db;
}

export async function onRequestPost({ request, env }) {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin') || '';
  const app = SELF_HOSTED.get(origin);
  // The post needs no preflight, so this check is what keeps other sites from
  // sending notes with the owner's login.
  if (origin !== url.origin && !app) return reply({ error: 'wrong origin' }, 403);
  const cors = app
    ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', Vary: 'Origin' }
    : {};
  const say = (obj, status) => reply(obj, status, cors);

  if (!(await authorized(request, env))) return say({ error: 'you are signed out. Reload the page.' }, 401);
  if (!env.FEEDBACK_TOKEN) return say({ error: 'the box is not set up yet (FEEDBACK_TOKEN is missing).' }, 503);

  let body;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return say({ error: 'that is too big.' }, 413);
    body = JSON.parse(raw);
  } catch {
    return say({ error: 'bad request.' }, 400);
  }
  const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const note = text(body?.note, 8000);
  if (!note) return say({ error: 'the note is empty.' }, 400);

  const page = text(body.page, 1000);
  const message = { note, page, title: text(body.title, 200), view: text(body.view, 20) };
  const name = app || gameAt(page);
  if (name) message.app = name;

  let key = '';
  if (body.screenshot !== undefined) {
    const jpeg = JPEG.exec(body.screenshot)?.[1];
    if (!jpeg) return say({ error: 'the screenshot is not a JPEG.' }, 400);
    key = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
    try {
      const db = await shots(env);
      await db.prepare('INSERT INTO feedback_shots (key, created_at, jpeg) VALUES (?1, ?2, ?3)').bind(key, Date.now(), jpeg).run();
    } catch (e) {
      console.error('feedback: screenshot not saved', e);
      return say({ error: 'the screenshot could not be saved. Try without it.' }, 500);
    }
    message.screenshot = SHOT_URL + key;
  }

  const fired = await fire(env, JSON.stringify(message));
  if (fired.error) {
    if (key) await env.SUGGESTIONS_DB.prepare('DELETE FROM feedback_shots WHERE key = ?1').bind(key).run().catch(() => {});
    return say({ error: fired.error }, 502);
  }
  return say({ ok: true, url: fired.url }, 200);
}

export async function onRequestGet({ request, env }) {
  const key = new URL(request.url).searchParams.get('shot') || '';
  const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'X-Content-Type-Options': 'nosniff' };
  const missing = () => new Response('Not found', { status: 404, headers });
  if (!/^[0-9a-f]{64}$/.test(key) || !env.SUGGESTIONS_DB) return missing();
  const db = await shots(env);
  const row = await db.prepare('SELECT jpeg FROM feedback_shots WHERE key = ?1').bind(key).first();
  if (!row) return missing();
  const bytes = Uint8Array.from(atob(row.jpeg), (c) => c.charCodeAt(0));
  return new Response(bytes, { headers: { ...headers, 'Content-Type': 'image/jpeg' } });
}

// "Bugtower (danielslloyd/Bugtower)" for a page under /apps/<slug>/.
function gameAt(page) {
  try {
    const slug = new URL(page).pathname.split('/')[2];
    return Object.hasOwn(REPOS, slug) ? `${slug} (danielslloyd/${REPOS[slug]})` : '';
  } catch {
    return '';
  }
}

async function fire(env, text) {
  try {
    const res = await fetch(FIRE_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.FEEDBACK_TOKEN}`,
        'anthropic-version': '2023-06-01',
        'anthropic-beta': 'experimental-cc-routine-2026-04-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(25000),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      const url = data.claude_code_session_url;
      return { url: typeof url === 'string' && url.startsWith('https://claude.ai/') ? url : undefined };
    }
    console.error('feedback: fire', res.status, data.error);
    if (res.status === 429) return { error: 'too many notes this hour (the limit is 30). Try again later.' };
    if (res.status === 401) return { error: 'Claude refused the token. It may have been replaced (docs/FEEDBACK.md).' };
    return { error: `Claude answered ${res.status}: ${String(data.error?.message || 'no reason given').slice(0, 200)}` };
  } catch {
    // It may have got through, so don't invite an instant resend.
    return { error: 'Claude did not answer. Check the project for a new thread before sending again.' };
  }
}
