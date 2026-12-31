// Cloudflare Pages Function: POST /api/books
//
// Owner-only endpoint for acting on books in src/content/books.yaml. Used by
// the owner-mode ("DRAFTS=1") /books page: it can publish a draft (drop
// `draft: true`, optionally set status/rating), update an already-published
// book's status/rating, send a published book back to drafts (`unpublish`),
// delete an entry outright, add a new book from an
// Amazon link (`add`, see addFromLink below), or clean up a wrong entry
// (`search` for candidate listings, then `replace` it with the one picked),
// mark which editions are owned (`update` with `owned`), or save the to-read
// order (`order`, written to src/data/to-read.json, not books.yaml),
// committing the change to GitHub — which triggers a rebuild. Edits are
// line-scoped so the diff stays minimal and the rest of the hand-authored
// file is preserved verbatim.
//
// Auth: the owner-mode site (DRAFTS=1) sits behind Cloudflare Zero Trust
// Access, so a request that arrives already carries a signed Access JWT —
// being signed in as the owner is the authentication, no token to type. We
// verify that JWT (issuer/expiry/audience/signature) and, failing that, fall
// back to the shared bearer token (used off the Access-protected host).
//
// Environment (owner-mode Pages project):
//   CF_ACCESS_TEAM_DOMAIN — e.g. "myteam.cloudflareaccess.com" (enables JWT auth)
//   CF_ACCESS_AUD         — the Access application AUD tag (recommended)
//   GH_TOKEN              — fine-grained GitHub PAT with contents:write on this repo
//   GH_REPO               — e.g. "danielslloyd/lloydio"
//   GH_BRANCH             — e.g. "master"
//   CAPTURE_TOKEN         — optional shared secret fallback (`Bearer <token>`)

import {
  lookupAmazon,
  lookupGoodreads,
  findDuplicate,
  bookLinks,
  appendEntry,
  searchListings,
  amazonCover,
  goodreadsPage,
  audiblePage,
} from '../_bookmeta.js';
import { githubGetFile, githubPutFile } from '../_owner.js';

const FILE = 'src/content/books.yaml';
const ORDER_FILE = 'src/data/to-read.json';
const EDITIONS = ['book', 'audiobook'];
const STATUSES = new Set(['to-read', 'reading', 'finished']);
const ACTIONS = new Set(['publish', 'update', 'delete', 'unpublish']);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export async function onRequestOptions() {
  return new Response(null, { headers: CORS });
}

export async function onRequestPost(context) {
  const { request, env } = context;

  if (!(await authorized(request, env))) {
    return json({ error: 'unauthorized' }, 401);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid JSON' }, 400);
  }

  // `add` has no id yet — it's a link to turn into a new entry.
  if (body.action === 'add') return body.pick ? addFromPick(body, env) : addFromLink(body, env);
  // Clean-up picker: list candidate listings (read-only), then rewrite the
  // entry as the one the owner chose.
  if (body.action === 'search') return searchCandidates(body);
  if (body.action === 'replace') return replaceEntry(body, env);

  if (body.action === 'order') return saveOrder(body, env);

  // Accept a single op ({ action, id, ... }) or a batch ({ ops: [...] }).
  const ops = Array.isArray(body.ops) ? body.ops : [body];
  const clean = [];
  for (const op of ops) {
    const id = typeof op.id === 'string' ? op.id.trim() : '';
    const action = ACTIONS.has(op.action) ? op.action : 'publish';
    if (!id) return json({ error: 'missing id' }, 400);
    const status = STATUSES.has(op.status) ? op.status : undefined;
    // `rating: null` clears the rating (a book moved back out of "read").
    const rating =
      op.rating === null
        ? null
        : Number.isInteger(op.rating) && op.rating >= 0 && op.rating <= 5
          ? op.rating
          : undefined;
    // Only `update` may restamp the date (the day a book was rated/finished).
    const date = action === 'update' && /^\d{4}-\d{2}-\d{2}$/.test(op.date || '') ? op.date : undefined;
    // `owned` replaces the whole list; [] clears it.
    const owned =
      action === 'update' && Array.isArray(op.owned) ? EDITIONS.filter((e) => op.owned.includes(e)) : undefined;
    clean.push({ id, action, status, rating, date, owned });
  }
  if (!clean.length) return json({ error: 'no ops' }, 400);

  const repo = env.GH_REPO;
  const branch = env.GH_BRANCH || 'master';
  const apiUrl = `https://api.github.com/repos/${repo}/contents/${FILE}?ref=${branch}`;
  const ghHeaders = {
    Authorization: `Bearer ${env.GH_TOKEN}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'lloydio-books',
  };

  // Fetch current file + sha.
  const getRes = await fetch(apiUrl, { headers: ghHeaders });
  if (!getRes.ok) {
    return json({ error: `github get ${getRes.status}` }, 502);
  }
  const meta = await getRes.json();
  const original = fromBase64(meta.content);

  let text = original;
  const applied = [];
  const missing = [];
  for (const op of clean) {
    const next = applyOp(text, op);
    if (next === null) {
      missing.push(op.id);
    } else {
      text = next;
      applied.push(op.id);
    }
  }

  if (missing.length) return json({ error: 'id not found', missing }, 404);
  if (text === original) return json({ ok: true, applied: [], note: 'no change' });

  const message =
    clean.length === 1
      ? `books: ${clean[0].action} ${clean[0].id}`
      : `books: ${clean[0].action} ${clean.length} entries`;

  const putRes = await fetch(`https://api.github.com/repos/${repo}/contents/${FILE}`, {
    method: 'PUT',
    headers: { ...ghHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, content: toBase64(text), sha: meta.sha, branch }),
  });
  if (!putRes.ok) {
    const detail = await putRes.text();
    return json({ error: `github put ${putRes.status}`, detail: detail.slice(0, 300) }, 502);
  }

  return json({ ok: true, applied });
}

// ---- order: drag-to-reorder on the to-read list --------------------------
//
// `ids` is the list as shown, top first. Rows the page didn't know about (e.g.
// saved from another tab) keep their place after the entry they followed.
async function saveOrder(body, env) {
  const ids = Array.isArray(body.ids) ? [...new Set(body.ids)] : [];
  if (!ids.length || ids.length > 5000 || !ids.every((id) => typeof id === 'string' && /^[\w-]{1,100}$/.test(id))) {
    return json({ error: 'bad ids' }, 400);
  }
  try {
    const { text, sha } = await githubGetFile(env, ORDER_FILE);
    const next = mergeOrder(text, ids);
    if (next === text) return json({ ok: true, result: 'unchanged' });
    await githubPutFile(env, ORDER_FILE, next, sha, 'books: reorder to-read');
    return json({ ok: true, result: 'ordered' });
  } catch (e) {
    return json({ error: String(e.message || e) }, 502);
  }
}

export function mergeOrder(text, ids) {
  const old = JSON.parse(text);
  const byId = new Map(old.map((e) => [e.id, e]));
  const out = ids.map((id) => byId.get(id) || { id });
  const shown = new Set(ids);
  old.forEach((e, i) => {
    if (shown.has(e.id)) return;
    const prev = i > 0 ? out.findIndex((o) => o.id === old[i - 1].id) : -1;
    out.splice(prev + 1, 0, e);
  });
  // One entry per line keeps diffs readable.
  return '[\n' + out.map((e) => '  ' + JSON.stringify(e)).join(',\n') + '\n]\n';
}

// ---- add: book link → new entry ---------------------------------------
//
// Looks the book up right away (functions/_bookmeta.js). A confident hit is
// appended as a published entry; a guess from the URL slug lands as a draft
// for review; a link we can't read at all is queued as an inbox note tagged
// `book` + status, which `process-inbox` (run in a Claude session) files.
async function addFromLink(body, env) {
  const url = typeof body.url === 'string' ? body.url.trim() : '';
  const status = STATUSES.has(body.status) ? body.status : 'to-read';
  if (!/^(https?:\/\/)?[^\s]+\.[^\s]+$/.test(url)) return json({ error: 'not a link' }, 400);

  try {
    const meta = (await lookupGoodreads(url)) || (await lookupAmazon(url));
    if (!meta || meta.confidence === 'none') {
      const path = await queueLink(env, url, status, body.draft === true);
      return json({ ok: true, result: 'queued', path });
    }

    const { text, sha } = await githubGetFile(env, FILE);
    const dupe =
      findDuplicate(text, meta.asin) ??
      (meta.goodreads ? findDuplicate(text, `show/${meta.goodreads.split('/').pop()}`) : null);
    if (dupe !== null) return json({ ok: true, result: 'duplicate', title: dupe || meta.asin });

    const draft = body.draft === true || meta.confidence !== 'high';
    const entry = {
      id: meta.asin,
      title: meta.title,
      author: meta.author,
      date: new Date().toISOString().slice(0, 10),
      status,
      cover: meta.cover,
      links: bookLinks(meta),
      draft,
    };
    // No ISBN (id is GR<n>): there's no Amazon product page to link, so search.
    if (meta.isbn10 === '') {
      const q = encodeURIComponent([meta.title.replace(/:.*$/, ''), meta.author.split(',')[0]].filter(Boolean).join(' '));
      entry.links.amazon = `https://www.amazon.com/s?k=${q}&i=stripbooks`;
    }
    await githubPutFile(env, FILE, appendEntry(text, entry), sha, `books: add ${meta.asin}`);
    return json({ ok: true, result: draft ? 'drafted' : 'added', entry });
  } catch (e) {
    return json({ error: String(e.message || e) }, 502);
  }
}

// `add` with a `pick` from `search` instead of a link (book suggestions that
// arrive as a title, on /inbox): the owner chose the listing, so it's published.
async function addFromPick(body, env) {
  const pick = readPick(body.pick);
  if (pick.error) return json({ error: pick.error }, 400);
  const status = STATUSES.has(body.status) ? body.status : 'to-read';
  try {
    const { text, sha } = await githubGetFile(env, FILE);
    const dupe = findDuplicate(text, pick.asin);
    if (dupe !== null) return json({ ok: true, result: 'duplicate', title: dupe || pick.asin });
    const entry = { ...(await entryFromPick(pick)), date: new Date().toISOString().slice(0, 10), status };
    await githubPutFile(env, FILE, appendEntry(text, entry), sha, `books: add ${pick.asin}`);
    return json({ ok: true, result: 'added', entry });
  } catch (e) {
    return json({ error: String(e.message || e) }, 502);
  }
}

// One note per queued link (per-file, like /api/capture) so process-inbox
// never races the hand-edited books.yaml.
async function queueLink(env, url, status, asDraft = false) {
  const now = new Date();
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
  const path = `src/content/notes/${now.toISOString().slice(0, 10)}-${stamp.slice(9)}-book-link.md`;
  const full = /^https?:\/\//i.test(url) ? url : 'https://' + url;
  const fm = [
    '---',
    'title: "Book link"',
    `url: ${JSON.stringify(full)}`,
    `date: ${now.toISOString()}`,
    `tags: ["book", ${JSON.stringify(status)}${asDraft ? ', "draft"' : ''}]`,
    // A bare queued link isn't public content; owner-mode builds only.
    'draft: true',
    'inbox: true',
    'source: capture',
    '---',
    '',
    'Queued from /books — the instant lookup could not read this link.',
    '',
  ].join('\n');
  await githubPutFile(env, path, fm, undefined, `capture: book link ${full}`);
  return path;
}

// ---- clean up: search → pick → replace -----------------------------------
//
// For drafts whose metadata is wrong (a narrator or foreword writer as the
// author, an SEO-stuffed title, the wrong edition). `search` returns up to 10
// listings (functions/_bookmeta.js searchListings); the owner picks at most
// one and `replace` makes it the canonical entry: id → the listing's ASIN,
// plus its title, author, cover and links. Date, status, rating, review,
// source and the draft flag are kept as they were.
async function searchCandidates(body) {
  const title = clip(body.title, 300);
  const author = clip(body.author, 200);
  if (!title) return json({ error: 'missing title' }, 400);
  // An ISBN id means the entry is a print edition; list those first.
  const prefer = /^\d{9}[\dX]$/.test(String(body.id || '')) ? 'print' : 'audiobook';
  try {
    const results = await searchListings({ title, author, prefer, limit: 10 });
    return json({ ok: true, results });
  } catch (e) {
    return json({ error: String(e.message || e) }, 502);
  }
}

const COVER_HOSTS = /^https:\/\/(m\.media-amazon\.com|images-na\.ssl-images-amazon\.com|covers\.openlibrary\.org)\//;

async function replaceEntry(body, env) {
  const id = typeof body.id === 'string' ? body.id.trim() : '';
  if (!/^[A-Za-z0-9_-]+$/.test(id)) return json({ error: 'missing id' }, 400);
  const pick = readPick(body.pick);
  if (pick.error) return json({ error: pick.error }, 400);
  const { asin } = pick;

  try {
    const { text, sha } = await githubGetFile(env, FILE);
    if (!new RegExp(`^- id:\\s*"?${id}"?\\s*$`, 'm').test(text)) {
      return json({ error: 'id not found', missing: [id] }, 404);
    }
    if (asin !== id) {
      const dupe = findDuplicate(text, asin, id);
      if (dupe !== null) return json({ ok: true, result: 'duplicate', title: dupe || asin });
    }

    const entry = await entryFromPick(pick);

    const next = rewriteEntry(text, id, entry);
    if (next === null) return json({ error: 'id not found', missing: [id] }, 404);
    if (next === text) return json({ ok: true, result: 'unchanged', entry });
    const message = asin === id ? `books: clean up ${id}` : `books: clean up ${id} -> ${asin}`;
    await githubPutFile(env, FILE, next, sha, message);
    return json({ ok: true, result: 'replaced', entry });
  } catch (e) {
    return json({ error: String(e.message || e) }, 502);
  }
}

// Validates a listing sent back by the client; { error } if it's unusable.
function readPick(raw) {
  const pick = raw || {};
  const asin = String(pick.asin || '').trim().toUpperCase();
  const title = clip(pick.title, 300);
  if (!/^[A-Z0-9]{10}$/.test(asin)) return { error: 'bad asin' };
  if (!title) return { error: 'missing title' };
  return {
    asin,
    title,
    author: clip(pick.author, 200),
    format: pick.format === 'print' ? 'print' : 'audiobook',
    cover: COVER_HOSTS.test(pick.cover || '') ? pick.cover : '',
  };
}

// Links: the listing's own store is the specific link. A print ISBN is an
// Amazon ASIN; an Audible ASIN often isn't, so Amazon stays a search there.
async function entryFromPick({ asin, title, author, format, cover: pickedCover }) {
  const [goodreads, audible, cover] = await Promise.all([
    goodreadsPage(asin),
    format === 'audiobook' ? `https://www.audible.com/pd/${asin}` : audiblePage(title, author),
    format === 'print' ? amazonCover(asin).then((c) => c || pickedCover) : pickedCover,
  ]);
  const links = bookLinks({ asin, title, author, goodreads, audible });
  if (format === 'audiobook') {
    const q = encodeURIComponent([title.replace(/:.*$/, ''), author.split(',')[0]].filter(Boolean).join(' '));
    links.amazon = `https://www.amazon.com/s?k=${q}&i=audible`;
  }
  return { id: asin, title, author, cover, links };
}

// Rewrite one entry's id/title/author/cover/links in place; every other line
// (date, status, rating, review, source, draft…) is kept verbatim. Returns the
// new text, or null if the id isn't in the file.
function rewriteEntry(text, id, e) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const starts = [];
  for (let i = 0; i < lines.length; i++) if (/^- /.test(lines[i])) starts.push(i);
  const s = starts.findIndex((i) => (lines[i].match(/^- id:\s*"?([^"\s]+)"?\s*$/) || [])[1] === id);
  if (s === -1) return null;
  const from = starts[s];
  const to = s + 1 < starts.length ? starts[s + 1] : lines.length;
  // Keep trailing blank lines outside the block so the spacing survives.
  let end = to;
  while (end > from + 1 && lines[end - 1].trim() === '') end--;
  const block = lines.slice(from, end);

  // A field runs from its "  key:" line through any deeper-indented lines
  // (wrapped scalars, block scalars, the links map).
  const span = (key) => {
    const i = block.findIndex((l) => l.startsWith(`  ${key}:`));
    if (i === -1) return null;
    let j = i + 1;
    while (j < block.length && (/^ {3,}\S/.test(block[j]) || block[j].trim() === '')) j++;
    return [i, j];
  };
  const set = (key, newLines, after) => {
    const at = span(key);
    if (at) block.splice(at[0], at[1] - at[0], ...newLines);
    else if (newLines.length) {
      const prev = after ? span(after) : null;
      block.splice(prev ? prev[1] : block.length, 0, ...newLines);
    }
  };

  block[0] = `- id: ${JSON.stringify(e.id)}`;
  set('title', [`  title: ${JSON.stringify(e.title)}`]);
  set('author', e.author ? [`  author: ${JSON.stringify(e.author)}`] : [], 'title');
  set('links', ['  links:', ...Object.entries(e.links).map(([k, v]) => `    ${k}: ${v}`)], 'status');
  set('cover', e.cover ? [`  cover: ${e.cover}`] : []);

  return [...lines.slice(0, from), ...block, ...lines.slice(end)].join(eol);
}

function clip(v, max) {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

// Apply one op to the YAML text via line-scoped edits. Returns the new text,
// or null if the id was not found.
function applyOp(text, op) {
  const lines = text.split('\n');
  // Entry boundaries: a top-level list item begins with "- " at column 0.
  const starts = [];
  for (let i = 0; i < lines.length; i++) if (/^- /.test(lines[i])) starts.push(i);

  let target = -1;
  for (let s = 0; s < starts.length; s++) {
    const i = starts[s];
    const m = lines[i].match(/^- id:\s*"?([^"\s]+)"?\s*$/);
    if (m && m[1] === op.id) {
      target = s;
      break;
    }
  }
  if (target === -1) return null;

  const from = starts[target];
  const to = target + 1 < starts.length ? starts[target + 1] : lines.length;
  let block = lines.slice(from, to);

  if (op.action === 'delete') {
    const out = [...lines.slice(0, from), ...lines.slice(to)];
    return out.join('\n');
  }

  // publish: drop `draft: true`. update: leave the draft flag alone (an
  // already-published entry has none). Both may set status / rating / date.
  // unpublish: kick a published book back to the drafts bucket.
  if (op.action === 'publish') block = block.filter((l) => !/^\s*draft:\s*true\s*$/.test(l));
  if (op.action === 'unpublish' && !block.some((l) => /^\s*draft:\s*true\s*$/.test(l))) {
    // Same field order appendEntry writes: … source, draft, cover.
    const si = block.findIndex((l) => /^\s*source:/.test(l));
    let at = si + 1;
    if (si === -1) {
      at = block.length;
      while (at > 1 && block[at - 1].trim() === '') at--;
    }
    block.splice(at, 0, '  draft: true');
  }

  if (op.status) {
    const si = block.findIndex((l) => /^\s*status:/.test(l));
    if (si !== -1) block[si] = block[si].replace(/status:.*/, `status: ${op.status}`);
  }

  if (op.rating === null) {
    block = block.filter((l) => !/^\s*rating:/.test(l));
  } else if (op.rating !== undefined) {
    const ri = block.findIndex((l) => /^\s*rating:/.test(l));
    if (ri !== -1) {
      block[ri] = block[ri].replace(/rating:.*/, `rating: ${op.rating}`);
    } else {
      // Insert after the status line (matching the file's field order).
      const si = block.findIndex((l) => /^\s*status:/.test(l));
      const at = si !== -1 ? si + 1 : 1;
      block.splice(at, 0, `  rating: ${op.rating}`);
    }
  }

  if (op.owned !== undefined) {
    block = block.filter((l) => !/^  owned:/.test(l));
    if (op.owned.length) {
      let at = block.findIndex((l) => /^  rating:/.test(l));
      if (at === -1) at = block.findIndex((l) => /^  status:/.test(l));
      block.splice(at === -1 ? 1 : at + 1, 0, `  owned: [${op.owned.join(', ')}]`);
    }
  }

  if (op.date) {
    const di = block.findIndex((l) => /^\s*date:/.test(l));
    if (di !== -1) block[di] = block[di].replace(/date:.*/, `date: ${op.date}`);
  }

  const out = [...lines.slice(0, from), ...block, ...lines.slice(to)];
  return out.join('\n');
}

// ---- Authorization ------------------------------------------------------
async function authorized(request, env) {
  // 1) Cloudflare Access JWT — the owner is already signed in to the
  //    Access-protected owner-mode site; no app token required.
  if (await verifyAccessJwt(request, env)) return true;
  // 2) Fallback: shared bearer token (public host / scripts).
  const auth = request.headers.get('Authorization') || '';
  if (env.CAPTURE_TOKEN && auth === `Bearer ${env.CAPTURE_TOKEN}`) return true;
  return false;
}

async function verifyAccessJwt(request, env) {
  const teamDomain = env.CF_ACCESS_TEAM_DOMAIN;
  if (!teamDomain) return false; // JWT auth not configured
  const token =
    request.headers.get('Cf-Access-Jwt-Assertion') || getCookie(request, 'CF_Authorization');
  if (!token) return false;
  try {
    const [h, p, s] = token.split('.');
    if (!h || !p || !s) return false;
    const header = JSON.parse(b64urlToStr(h));
    if (header.alg !== 'RS256') return false;
    const payload = JSON.parse(b64urlToStr(p));
    const now = Math.floor(Date.now() / 1000);
    if (payload.exp && now >= payload.exp) return false;
    if (payload.nbf && now < payload.nbf) return false;
    const issuer = `https://${teamDomain}`;
    if (payload.iss && payload.iss !== issuer) return false;
    if (env.CF_ACCESS_AUD) {
      const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
      if (!auds.includes(env.CF_ACCESS_AUD)) return false;
    }
    const certs = await fetch(`${issuer}/cdn-cgi/access/certs`).then((r) => r.json());
    const jwk = (certs.keys || []).find((k) => k.kid === header.kid);
    if (!jwk) return false;
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const data = new TextEncoder().encode(`${h}.${p}`);
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(s), data);
  } catch {
    return false;
  }
}

function getCookie(request, name) {
  const c = request.headers.get('Cookie') || '';
  const m = c.match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  return m ? decodeURIComponent(m[1]) : null;
}

function b64urlToBytes(str) {
  let s = str.replace(/-/g, '+').replace(/_/g, '/');
  if (s.length % 4) s += '='.repeat(4 - (s.length % 4));
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function b64urlToStr(str) {
  return new TextDecoder().decode(b64urlToBytes(str));
}

function fromBase64(b64) {
  const bin = atob((b64 || '').replace(/\n/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function toBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  });
}
