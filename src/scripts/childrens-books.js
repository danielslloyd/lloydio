// /books/childrens: shared filters, the cover map and the grouped list.
//
// Each book is one server-rendered <li data-i>. The map draws from the JSON in
// #kid-data (same index) and its detail panel copies the <li>, so there is one
// copy of every book's text and links.
const $ = (id) => document.getElementById(id);
const data = JSON.parse($('kid-data').textContent);
const items = Array.from(document.querySelectorAll('.kid-section li')).sort((a, b) => a.dataset.i - b.dataset.i);
const books = data.books.map(([x, y, cluster, themes, cover], i) => {
  const li = items[i];
  const d = li.dataset;
  return {
    x, y, cluster, themes, cover, li,
    title: li.querySelector('.title').firstChild.textContent,
    text: d.text, min: Number(d.min), max: Number(d.max), format: d.format, top: Boolean(d.top), category: d.category,
    on: true,
  };
});
const clusterColor = (k) => `hsl(${(k * 137.5) % 360} 62% ${k % 2 ? 42 : 52}%)`;

const form = $('kid-filters');
const root = $('kids');
const picked = new Set(); // cluster indexes lit up from the chips
let view = 'map';
let selected = -1;
let hovered = -1;
try { view = localStorage.getItem('kids-view') === 'list' ? 'list' : 'map'; } catch {}

/* ---- filters ---------------------------------------------------------- */
let wasActive = false;
function apply() {
  const words = form.q.value.toLowerCase().split(/\s+/).filter(Boolean);
  const age = Number(form.age.value);
  const format = form.format.value;
  const theme = form.theme.value;
  const top = form.top.checked;
  const active = Boolean(words.length || age || format || theme || top || picked.size);
  const perCluster = data.clusters.map(() => 0);
  let shown = 0;
  for (const b of books) {
    const rest =
      (!age || (age >= b.min && age <= b.max)) &&
      (!format || b.format === format) &&
      (!theme || b.themes.includes(Number(theme))) &&
      (!top || b.top) &&
      words.every((w) => b.text.includes(w));
    if (rest) perCluster[b.cluster]++;
    b.on = rest && (!picked.size || picked.has(b.cluster));
    b.li.hidden = !b.on;
    if (b.on) shown++;
  }
  chips.forEach((c, k) => {
    c.setAttribute('aria-pressed', picked.has(k));
    c.classList.toggle('dim', !perCluster[k]);
    c.querySelector('small').textContent = perCluster[k];
  });
  $('kid-clear').hidden = !active;
  $('kid-count').textContent = shown;
  $('kid-none').hidden = shown > 0;
  for (const s of sections) {
    const n = s.items.reduce((sum, li) => sum + !li.hidden, 0);
    s.count.textContent = n;
    s.el.hidden = n === 0;
    // Open the matches when filtering starts and close again when it ends; in
    // between, leave sections the reader has toggled alone.
    if (active !== wasActive) s.el.open = active;
  }
  wasActive = active;
  redraw();
}

const chips = data.clusters.map((c, k) => {
  const b = document.createElement('button');
  b.type = 'button';
  const swatch = document.createElement('i');
  swatch.style.background = clusterColor(k);
  b.append(swatch, c.name + ' ', document.createElement('small'));
  b.addEventListener('click', () => { picked.has(k) ? picked.delete(k) : picked.add(k); apply(); });
  $('kid-chips').append(b);
  return b;
});
form.addEventListener('input', (ev) => { if (ev.target.name === 'group') regroup(); apply(); });
form.addEventListener('submit', (ev) => ev.preventDefault());
$('kid-clear').addEventListener('click', () => {
  const group = form.group.value;
  form.reset();
  form.group.value = group;
  picked.clear();
  apply();
});

/* ---- list: grouped by category or by cluster -------------------------- */
let sections = [];
let grouped = '';
function regroup() {
  if (form.group.value === grouped) return;
  grouped = form.group.value;
  const byCluster = form.group.value === 'cluster';
  const names = byCluster ? data.clusters.map((c) => c.name) : data.categories;
  const list = $('kid-list');
  list.querySelectorAll('.kid-section').forEach((el, i) => { if (i) el.remove(); });
  const proto = list.querySelector('.kid-section');
  sections = names.map((name) => {
    const el = proto.cloneNode(false);
    const summary = proto.querySelector('summary').cloneNode(true);
    summary.firstChild.textContent = name + ' ';
    const ul = proto.querySelector('ul').cloneNode(false);
    const own = books.filter((b) => (byCluster ? data.clusters[b.cluster].name : b.category) === name).map((b) => b.li);
    ul.append(...own);
    el.append(summary, ul);
    el.open = wasActive;
    return { el, count: summary.querySelector('.count'), items: own };
  });
  proto.remove();
  list.append(...sections.map((s) => s.el));
}

/* ---- map -------------------------------------------------------------- */
const canvas = $('kid-canvas');
const ctx = canvas.getContext('2d');
const stage = canvas.parentElement;
const tip = $('kid-tip');
let W = 0, H = 0, dpr = 1;
let T = { s: 1, x: 0, y: 0 };
let rects = [];
let frame = 0;
const redraw = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); }); };

const sheets = new Map();
function sheet(name) {
  let im = sheets.get(name);
  if (!im) {
    im = new Image();
    im.onload = redraw;
    im.src = `/covers/childrens/${name}.webp`;
    sheets.set(name, im);
  }
  return im.complete && im.naturalWidth ? im : null;
}

const pad = () => Math.min(W, H) * 0.06;
const baseX = (x) => pad() + x * (W - 2 * pad());
const baseY = (y) => pad() + y * (H - 2 * pad());
const toX = (x) => baseX(x) * T.s + T.x;
const toY = (y) => baseY(y) * T.s + T.y;

function draw() {
  if (view !== 'map' || !W) return;
  const css = getComputedStyle(document.documentElement);
  const color = (name) => css.getPropertyValue(name).trim();
  const fg = color('--fg'), bg = color('--bg');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.imageSmoothingQuality = 'high';
  const base = Math.max(13, Math.min(W, H) / 28) * Math.pow(T.s, 0.72);

  // Filtered-out books stay as faint dots, so the shape of the map holds.
  ctx.globalAlpha = 0.18;
  for (const b of books) {
    if (b.on) continue;
    ctx.fillStyle = clusterColor(b.cluster);
    ctx.beginPath();
    ctx.arc(toX(b.x), toY(b.y), Math.max(2, base * 0.16), 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const front = (i) => (i === selected ? 2 : i === hovered ? 1 : 0);
  const order = books.map((_, i) => i).filter((i) => books[i].on)
    .sort((a, b) => front(a) - front(b) || books[a].y - books[b].y);
  rects = [];
  for (const i of order) {
    const b = books[i];
    const size = base * (front(i) ? 1.9 : 1);
    let h = size * 1.32;
    let w = b.cover ? (h * b.cover[3]) / b.cover[4] : h * 0.75;
    if (w > size * 1.9) { h *= (size * 1.9) / w; w = size * 1.9; }
    const x = toX(b.x) - w / 2, y = toY(b.y) - h / 2;
    if (x > W || y > H || x + w < 0 || y + h < 0) continue;
    ctx.fillStyle = clusterColor(b.cluster);
    ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
    if (b.cover) {
      const [n, cx, cy, cw, ch] = b.cover;
      const large = h * dpr > ch * 0.55 ? sheet(String(n)) : null;
      const im = large || sheet(`${n}-s`);
      const k = large ? 1 : 0.5;
      if (im) ctx.drawImage(im, cx * k, cy * k, cw * k, ch * k, x, y, w, h);
    }
    if (i === selected) {
      ctx.strokeStyle = fg;
      ctx.lineWidth = 2;
      ctx.strokeRect(x - 4, y - 4, w + 8, h + 8);
    }
    rects.push([i, x - 2, y - 2, w + 4, h + 4]);
  }

  // Cluster names, nudged up or down where two would overlap.
  const fs = Math.round(Math.min(17, Math.max(W < 500 ? 10 : 12, W / 70)));
  const lh = fs * 1.8;
  ctx.font = `600 ${fs}px ${getComputedStyle(document.body).fontFamily}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const placed = [];
  data.clusters.forEach((c, k) => {
    if (picked.size && !picked.has(k)) return;
    const x = toX(c.x), y0 = toY(c.y);
    if (x < -80 || x > W + 80 || y0 < -20 || y0 > H + 20) return;
    const w = ctx.measureText(c.name).width + 20;
    const cx = T.s === 1 ? Math.min(W - w / 2 - 4, Math.max(w / 2 + 4, x)) : x;
    const free = (y) => !placed.some((p) => Math.abs(p[0] - cx) < (p[2] + w) / 2 && Math.abs(p[1] - y) < lh);
    const y = [0, 1, -1, 2, -2, 3, -3, 4, -4].map((o) => y0 + o * lh).find(free) ?? y0;
    placed.push([cx, y, w]);
    ctx.globalAlpha = 0.88;
    ctx.fillStyle = bg;
    ctx.fillRect(cx - w / 2, y - lh / 2 + 1, w, lh - 2);
    ctx.globalAlpha = 1;
    ctx.fillStyle = clusterColor(k);
    ctx.fillRect(cx - w / 2, y - lh / 2 + 1, 4, lh - 2);
    ctx.fillStyle = fg;
    ctx.fillText(c.name, cx + 2, y + 1);
  });
}

function resize() {
  const r = stage.getBoundingClientRect();
  if (!r.width) return;
  // Keep the same spot in view when the map changes size.
  if (W) { T.x *= r.width / W; T.y *= r.height / H; }
  dpr = window.devicePixelRatio || 1;
  W = r.width;
  H = r.height;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  draw();
}
new ResizeObserver(resize).observe(stage);
new MutationObserver(redraw).observe(document.documentElement, { attributeFilter: ['data-theme'] });

function hit(x, y) {
  for (let k = rects.length - 1; k >= 0; k--) {
    const [i, rx, ry, w, h] = rects[k];
    if (x >= rx && x <= rx + w && y >= ry && y <= ry + h) return i;
  }
  return -1;
}
function zoomAt(x, y, by) {
  const s = Math.min(14, Math.max(0.6, T.s * by));
  const k = s / T.s;
  T = { s, x: x - (x - T.x) * k, y: y - (y - T.y) * k };
  redraw();
}
function centerOn(i) {
  const s = Math.max(T.s, 2.6);
  T = { s, x: W / 2 - baseX(books[i].x) * s, y: H / 2 - baseY(books[i].y) * s };
}

function hover(i, x, y) {
  if (i !== hovered) { hovered = i; redraw(); }
  tip.hidden = i < 0;
  if (i < 0) return;
  tip.textContent = books[i].title;
  tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth - 8, x + 14)) + 'px';
  tip.style.top = Math.max(0, Math.min(H - tip.offsetHeight - 8, y + 14)) + 'px';
}

// Pointer events: drag to pan, pinch to zoom, tap to pick.
const pointers = new Map();
let drag = null, pinch = null, moved = 0;
canvas.addEventListener('pointerdown', (ev) => {
  canvas.setPointerCapture(ev.pointerId);
  pointers.set(ev.pointerId, { x: ev.offsetX, y: ev.offsetY });
  if (pointers.size === 1) {
    moved = 0;
    drag = { x: ev.offsetX, y: ev.offsetY, tx: T.x, ty: T.y };
  } else {
    const [a, b] = [...pointers.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), s: T.s };
    drag = null;
    moved = 99;
  }
});
canvas.addEventListener('pointermove', (ev) => {
  if (pointers.has(ev.pointerId)) pointers.set(ev.pointerId, { x: ev.offsetX, y: ev.offsetY });
  if (pinch && pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, (pinch.s * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.d / T.s);
  } else if (drag) {
    const dx = ev.offsetX - drag.x, dy = ev.offsetY - drag.y;
    moved = Math.max(moved, Math.hypot(dx, dy));
    if (moved > 4) { T.x = drag.tx + dx; T.y = drag.ty + dy; hover(-1); redraw(); }
  } else if (ev.pointerType === 'mouse') {
    hover(hit(ev.offsetX, ev.offsetY), ev.offsetX, ev.offsetY);
  }
});
function release(ev) {
  pointers.delete(ev.pointerId);
  if (pointers.size < 2) pinch = null;
  if (ev.type === 'pointerup' && drag && moved <= 4) {
    const i = hit(ev.offsetX, ev.offsetY);
    if (i >= 0) select(i);
  }
  const [p] = [...pointers.values()];
  drag = p ? { x: p.x, y: p.y, tx: T.x, ty: T.y } : null;
}
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('pointerleave', () => hover(-1));
canvas.addEventListener('wheel', (ev) => {
  ev.preventDefault();
  zoomAt(ev.offsetX, ev.offsetY, Math.exp(-ev.deltaY * 0.0018));
}, { passive: false });
$('kid-in').addEventListener('click', () => zoomAt(W / 2, H / 2, 1.5));
$('kid-out').addEventListener('click', () => zoomAt(W / 2, H / 2, 1 / 1.5));
$('kid-fit').addEventListener('click', () => { T = { s: 1, x: 0, y: 0 }; redraw(); });

/* ---- detail panel ----------------------------------------------------- */
const panel = $('kid-panel');
function coverEl(b, width, height, large) {
  const el = document.createElement('span');
  el.className = 'kid-cover';
  if (!b.cover) {
    el.classList.add('blank');
    el.style.cssText = `width:${width * 0.8}px;height:${height * 0.8}px`;
    return el;
  }
  const [n, x, y, w, h] = b.cover;
  const k = Math.min(width / w, height / h);
  el.style.cssText = `width:${w * k}px;height:${h * k}px;background:url(/covers/childrens/${n}${large ? '' : '-s'}.webp) ${-x * k}px ${-y * k}px / ${1800 * k}px ${2400 * k}px`;
  return el;
}
function select(i, center) {
  selected = i;
  const b = books[i];
  const copy = document.createElement('div');
  copy.className = 'copy';
  copy.append(...Array.from(b.li.querySelector('.body').childNodes, (n) => n.cloneNode(true)));
  const where = document.createElement('p');
  where.className = 'where';
  where.textContent = [data.clusters[b.cluster].name, ...b.themes.map((t) => data.themes[t])].join(' · ');
  const near = document.createElement('div');
  near.className = 'near';
  books.map((o, j) => [j, (o.x - b.x) ** 2 + (o.y - b.y) ** 2])
    .filter(([j]) => j !== i)
    .sort((a, c) => a[1] - c[1])
    .slice(0, 8)
    .forEach(([j]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.title = btn.ariaLabel = books[j].title;
      btn.append(coverEl(books[j], 62, 84));
      btn.addEventListener('click', () => select(j, true));
      near.append(btn);
    });
  const heading = document.createElement('h2');
  heading.textContent = 'Nearest on the map';
  $('kid-detail').replaceChildren(coverEl(b, 180, 240, true), copy, where, heading, near);
  panel.classList.add('open');
  panel.scrollTop = 0;
  if (center) centerOn(i);
  redraw();
}
$('kid-close').addEventListener('click', () => {
  selected = -1;
  panel.classList.remove('open');
  redraw();
});

/* ---- view switch ------------------------------------------------------ */
const tabs = Array.from(document.querySelectorAll('[data-view]'));
function show(next) {
  view = next;
  root.dataset.show = view;
  tabs.forEach((t) => t.setAttribute('aria-pressed', t.dataset.view === view));
  if (view === 'map') resize();
}
tabs.forEach((t) => t.addEventListener('click', () => {
  show(t.dataset.view);
  try { localStorage.setItem('kids-view', view); } catch {}
}));

regroup();
show(view);
apply();
// The browser may restore filter values on back/forward.
window.addEventListener('pageshow', () => { regroup(); apply(); });
