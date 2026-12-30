// /books: the list / map switch and the map's filters.
//
// The map (book-map.js) takes positions from the JSON in #book-map-data. Title,
// author, cover, rating and links come from the book's row in the list, so an
// inline edit made this session shows on the map too.
import { createBookMap, clusterColor } from './book-map.js';

const $ = (id) => document.getElementById(id);
const root = $('my-books');
const form = $('map-filters');
const data = JSON.parse($('book-map-data').textContent);
const picked = new Set(); // cluster indexes lit up from the chips
const books = [];
const chips = [];
let map = null;

// Amazon's image host resizes by name: x.jpg → x._SY160_.jpg.
const small = (src) =>
  src.includes('/images/P/') ? src : src.replace(/(\._[^/]*_)?\.jpg$/, '._SY160_.jpg');

function status(b) {
  return b.row.closest('.book-section')?.dataset.status;
}

function describe(b) {
  const copy = document.createElement('div');
  copy.className = 'copy';
  const title = document.createElement('strong');
  title.textContent = b.title;
  const author = document.createElement('div');
  author.textContent = b.author;
  const state = b.row.querySelector('.state-label')?.cloneNode(true) ?? '';
  const links = document.createElement('p');
  links.className = 'map-links';
  links.append(...Array.from(b.row.querySelectorAll('.book-links > *'), (n) => n.cloneNode(true)));
  copy.append(title, author, state, links);
  const where = document.createElement('p');
  where.className = 'where';
  where.textContent = [data.clusters[b.cluster].name, ...b.themes].join(' · ');
  return [copy, where];
}

function apply() {
  const words = form.q.value.toLowerCase().split(/\s+/).filter(Boolean);
  const want = form.status.value;
  const theme = form.theme.value;
  const perCluster = data.clusters.map(() => 0);
  let shown = 0;
  for (const b of books) {
    const rest =
      (!want || status(b) === want) &&
      (!theme || b.themes.includes(theme)) &&
      words.every((w) => b.text.includes(w)) &&
      b.row.isConnected;
    if (rest) perCluster[b.cluster]++;
    b.on = rest && (!picked.size || picked.has(b.cluster));
    if (b.on) shown++;
  }
  chips.forEach((c, k) => {
    c.setAttribute('aria-pressed', picked.has(k));
    c.classList.toggle('dim', !perCluster[k]);
    c.querySelector('small').textContent = perCluster[k];
  });
  $('map-count').textContent = shown;
  $('map-clear').hidden = !(words.length || want || theme || picked.size);
  map.redraw();
}

// Built the first time the map is opened, so the list doesn't load its covers.
function build() {
  const rows = new Map(Array.from(root.querySelectorAll('.book-table .book-row[data-map-id]'), (r) => [r.dataset.mapId, r]));
  for (const [id, x, y, cluster, themes] of data.books) {
    const row = rows.get(id);
    if (!row) continue;
    const title = row.querySelector('.title').textContent;
    const author = row.querySelector('.author').textContent;
    const src = row.querySelector('.cover-image')?.src;
    books.push({
      x, y, cluster, themes, row, title, author, on: true,
      cover: src ? { src, small: small(src) } : null,
      text: [title, author, data.clusters[cluster].name, ...themes].join(' ').toLowerCase(),
    });
  }
  data.clusters.forEach((c, k) => {
    const b = document.createElement('button');
    b.type = 'button';
    const swatch = document.createElement('i');
    swatch.style.background = clusterColor(k);
    b.append(swatch, c.name + ' ', document.createElement('small'));
    b.addEventListener('click', () => { picked.has(k) ? picked.delete(k) : picked.add(k); apply(); });
    $('map-chips').append(b);
    chips.push(b);
  });
  map = createBookMap(root.querySelector('.book-map'), {
    clusters: data.clusters, books, describe, litClusters: () => picked,
  });
  form.addEventListener('input', apply);
  form.addEventListener('submit', (ev) => ev.preventDefault());
  $('map-clear').addEventListener('click', () => { form.reset(); picked.clear(); apply(); });
}

const views = Array.from(root.querySelectorAll('[data-view]'));
function show(view) {
  root.dataset.show = view;
  views.forEach((t) => t.setAttribute('aria-pressed', t.dataset.view === view));
  if (view !== 'map') return;
  if (!map) build();
  map.resize();
  apply();
}
views.forEach((t) => t.addEventListener('click', () => {
  show(t.dataset.view);
  try { localStorage.setItem('books-view', t.dataset.view); } catch {}
}));
let saved = 'list';
try { saved = localStorage.getItem('books-view') === 'map' ? 'map' : 'list'; } catch {}
show(saved);
