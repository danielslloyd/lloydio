// Owner-mode suggestions on /inbox (src/components/Suggestions.astro).
// Everything shown here was typed by strangers: text goes in via textContent,
// and links only if they parse as http(s).
const root = document.getElementById('suggestions');
const list = root.querySelector('.sg-list');
const summary = root.querySelector('.sg-summary');
const toggle = root.querySelector('.sg-toggle');
const TOKEN_KEY = 'captureToken';
let handled = false;

async function post(url, body, retry = true) {
  const token = localStorage.getItem(TOKEN_KEY) || '';
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body),
  });
  if (res.status === 401 && retry) {
    // Not signed in via Access: fall back to the shared token, once.
    const t = (prompt('Not authenticated. Owner token (CAPTURE_TOKEN):') || '').trim();
    if (!t) throw new Error('unauthorized');
    localStorage.setItem(TOKEN_KEY, t);
    return post(url, body, false);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `request failed (${res.status})`);
  return data;
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

// The first link in what they typed, with or without https://.
function findLink(text) {
  const m = text.match(/https?:\/\/[^\s<>"']+|\b(?:[\w-]+\.)+[a-z]{2,}\/[^\s<>"']+/i);
  if (!m) return null;
  const raw = m[0].replace(/[.,;:!?)\]]+$/, '');
  try {
    const u = new URL(/^https?:/i.test(raw) ? raw : `https://${raw}`);
    return { raw, href: u.href };
  } catch {
    return null;
  }
}

function bookText(text, link) {
  const p = el('div', 'sg-book');
  if (!link) {
    p.textContent = text;
    return p;
  }
  const at = text.indexOf(link.raw);
  const a = el('a', '', link.raw);
  a.href = link.href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  p.append(text.slice(0, at), a, text.slice(at + link.raw.length));
  return p;
}

const ADDED = {
  added: 'added to to-read',
  drafted: 'added to book drafts, because the title is a guess',
  queued: 'could not read that link, so it is queued in the inbox',
  duplicate: 'already on your list',
};

function card(s) {
  const box = el('article', 'note sg');
  const link = findLink(s.book);
  const say = el('span', 'sg-msg');
  const buttons = el('div', 'sg-actions');
  const picks = el('div', 'sg-picks');

  const who = el('div', 'sg-who');
  who.append(el('span', 'draft-chip', s.kind.replace('childrens-', "children's ")), ' ', el('strong', '', s.name), ` · ${new Date(s.created_at).toLocaleString()}`);
  if (s.status !== 'new') who.append(` · ${s.status}`);

  const from = el('div', 'sg-from', `IP ${s.ip} · `);
  const device = el('button', 'sg-device', s.label || `device ${s.device_id.slice(0, 6)}`);
  device.type = 'button';
  device.dataset.device = s.device_id;
  device.title = 'Name this device';
  device.addEventListener('click', () => labelDevice(s, device, say));
  from.append(device);

  box.append(who, bookText(s.book, link));
  if (s.note) box.append(el('div', 'sg-note', s.note));
  box.append(from, buttons, picks);

  const run = async (doing, task) => {
    box.querySelectorAll('button').forEach((b) => (b.disabled = true));
    say.textContent = doing;
    try {
      await task();
    } catch (e) {
      say.textContent = `failed: ${e.message}`;
    }
    box.querySelectorAll('button').forEach((b) => (b.disabled = false));
  };
  const button = (label, fn) => {
    const b = el('button', 'sg-act', label);
    b.type = 'button';
    b.addEventListener('click', fn);
    buttons.append(b);
  };
  const mark = (to, text) =>
    run('saving…', async () => {
      await post('/api/suggestions', { action: 'set', id: s.id, status: to });
      done(box, text);
    });
  const add = (body) =>
    run('adding…', async () => {
      const r = await post('/api/books', { action: 'add', status: 'to-read', ...body });
      await post('/api/suggestions', { action: 'set', id: s.id, status: 'added' });
      done(box, ADDED[r.result] || r.result);
    });

  if (s.status === 'new') {
    // Only books have somewhere to go in one click; the rest are filed by hand.
    if (s.kind === 'book') {
      if (link) button('add to to-read', () => add({ url: link.href }));
      button(link ? 'search instead' : 'find and add', () => showSearch(s, link, picks, run, say, add));
    } else {
      button('done', () => mark('done', 'done'));
    }
    button('dismiss', () => mark('dismissed', 'dismissed'));
  } else {
    button('move back to new', () => mark('new', 'moved back'));
    button('delete for good', () => {
      if (!confirm(`Delete this suggestion from ${s.name}?`)) return;
      run('deleting…', async () => {
        await post('/api/suggestions', { action: 'delete', id: s.id });
        done(box, 'deleted');
      });
    });
  }
  buttons.append(say);
  return box;
}

function done(box, text) {
  box.classList.add('sg-done');
  box.querySelector('.sg-picks').replaceChildren();
  box.querySelector('.sg-actions').replaceChildren(el('span', 'sg-msg', text));
  if (!handled) count();
}

function count() {
  const n = list.querySelectorAll('.sg:not(.sg-done)').length;
  summary.textContent = n ? `${n} new` : 'none waiting';
}

// Titles typed as text: pick the right listing, then add that one.
function showSearch(s, link, picks, run, say, add) {
  if (picks.childElementCount) return picks.replaceChildren();
  const form = el('form', 'sg-search');
  const input = el('input');
  input.setAttribute('aria-label', 'Title by author');
  input.value = (link ? s.book.replace(link.raw, '') : s.book).trim();
  const go = el('button', 'sg-act', 'search');
  const results = el('div');
  form.append(input, go);
  picks.append(form, results);
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    run('searching…', async () => {
      const [, title, author] = q.match(/^(.+)\s+by\s+(.+)$/i) || [null, q, ''];
      let { results: hits } = await post('/api/books', { action: 'search', title, author });
      // "by" may be part of the title ("Death by Black Hole").
      if (!hits.length && author) ({ results: hits } = await post('/api/books', { action: 'search', title: q }));
      say.textContent = hits.length ? '' : 'nothing found; try other words';
      results.replaceChildren(
        ...hits.map((h) => {
          const b = el('button', 'sg-pick');
          b.type = 'button';
          if (h.cover) {
            const img = el('img');
            img.src = h.cover;
            img.alt = '';
            b.append(img);
          }
          const t = el('span');
          t.append(el('strong', '', h.title), ` ${h.author}`);
          t.append(el('small', '', [h.format, h.year, h.edition].filter(Boolean).join(' · ')));
          b.append(t);
          b.addEventListener('click', () => add({ pick: h }));
          return b;
        })
      );
    });
  });
  if (input.value) form.requestSubmit();
  else input.focus();
}

async function labelDevice(s, button, say) {
  const label = prompt('Name for this device (empty clears it):', s.label);
  if (label === null) return;
  try {
    const r = await post('/api/suggestions', { action: 'label', device: s.device_id, label });
    list.querySelectorAll(`[data-device="${CSS.escape(s.device_id)}"]`).forEach((b) => {
      b.textContent = r.label || `device ${s.device_id.slice(0, 6)}`;
    });
    s.label = r.label;
  } catch (e) {
    say.textContent = `failed: ${e.message}`;
  }
}

async function load() {
  toggle.textContent = handled ? 'show new' : 'show handled';
  summary.textContent = 'loading…';
  try {
    const data = await post('/api/suggestions', { action: 'list', handled });
    list.replaceChildren(...data.suggestions.map(card));
    if (!data.configured) summary.textContent = 'not set up yet: see docs/SUGGESTIONS.md';
    else if (handled) summary.textContent = `${data.suggestions.length} handled`;
    else count();
    toggle.hidden = !data.configured;
  } catch (e) {
    summary.textContent = `could not load: ${e.message}`;
  }
}

toggle.addEventListener('click', () => {
  handled = !handled;
  load();
});
load();
