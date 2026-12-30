// /books/childrens: shared filters, the cover map and the grouped list.
//
// Each book is one server-rendered <li data-i>. The map (book-map.js) draws from
// the JSON in #kid-data (same index) and its panel copies the <li>, so there is one
// copy of every book's text and links.
import { createBookMap, clusterColor } from './book-map.js';

const $ = (id) => document.getElementById(id);
const data = JSON.parse($('kid-data').textContent);
const items = Array.from(document.querySelectorAll('.kid-section li')).sort((a, b) => a.dataset.i - b.dataset.i);
const books = data.books.map(([x, y, cluster, themes, cover], i) => {
  const li = items[i];
  const d = li.dataset;
  return {
    x, y, cluster, themes, li,
    cover: cover ? { src: `/covers/childrens/${cover[0]}.webp`, small: `/covers/childrens/${cover[0]}-s.webp`, crop: cover.slice(1), sheet: [1800, 2400] } : null,
    title: li.querySelector('.title').firstChild.textContent,
    text: d.text, min: Number(d.min), max: Number(d.max), format: d.format, top: Boolean(d.top), category: d.category,
    on: true,
  };
});

const form = $('kid-filters');
const root = $('kids');
const picked = new Set(); // cluster indexes lit up from the chips
let view = 'map';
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
  map.redraw();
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
const map = createBookMap(document.querySelector('.book-map'), {
  clusters: data.clusters,
  books,
  litClusters: () => picked,
  describe(b) {
    const copy = document.createElement('div');
    copy.className = 'copy';
    copy.append(...Array.from(b.li.querySelector('.body').childNodes, (n) => n.cloneNode(true)));
    const where = document.createElement('p');
    where.className = 'where';
    where.textContent = [data.clusters[b.cluster].name, ...b.themes.map((t) => data.themes[t])].join(' · ');
    return [copy, where];
  },
});

/* ---- view switch ------------------------------------------------------ */
const tabs = Array.from(document.querySelectorAll('[data-view]'));
function show(next) {
  view = next;
  root.dataset.show = view;
  tabs.forEach((t) => t.setAttribute('aria-pressed', t.dataset.view === view));
  if (view === 'map') map.resize();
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
