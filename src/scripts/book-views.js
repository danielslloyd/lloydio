// The list / map / both switch on the pages under /books, and what ties the
// list to the map: hovering a book or a section heading lights it up on the
// map, and picking a cover in the "both" view jumps to the book in the list.
// Markup and styles: BookViews.astro; the switch itself is in BookTabs.astro.
import { createBookMap, clusterColor } from './book-map.js';

const VIEWS = ['list', 'map', 'both'];

/**
 * key       localStorage name for the visitor's choice
 * load      () => { books, clusters }, called when a map is first shown. Each
 *           book has what book-map.js needs plus `el`, its element in the list.
 * describe  see book-map.js
 */
export function setupBookViews({ key, load, describe }) {
  const root = document.querySelector('.book-views');
  const list = root.querySelector('.list-pane');
  const tabs = Array.from(document.querySelectorAll('.view-switch [data-view]'));
  const picked = new Set(); // clusters lit up from the chips (map view)
  let view = root.dataset.show;
  let books = [];
  let indexOf = new Map(); // list element → book index
  let map = null;

  function build() {
    const data = load();
    books = data.books;
    indexOf = new Map(books.map((b, i) => [b.el, i]));
    map = createBookMap(root.querySelector('.book-map'), {
      clusters: data.clusters, books, describe, litClusters: () => (view === 'map' ? picked : new Set()), onPick: jump,
    });
    data.clusters.forEach((c, k) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.setAttribute('aria-pressed', 'false');
      const swatch = document.createElement('i');
      swatch.style.background = clusterColor(k);
      const count = document.createElement('small');
      count.textContent = books.filter((b) => b.cluster === k).length;
      chip.append(swatch, c.name + ' ', count);
      chip.addEventListener('click', () => {
        if (!picked.delete(k)) picked.add(k);
        chip.setAttribute('aria-pressed', picked.has(k));
        refresh();
      });
      root.querySelector('.map-chips').append(chip);
    });
  }

  // Rows can leave the list while the page is open (owner mode).
  function refresh() {
    for (const b of books) b.on = b.el.isConnected && (view !== 'map' || !picked.size || picked.has(b.cluster));
    map.redraw();
  }

  // The map's height is what is left of the window below this point.
  function place() {
    root.style.setProperty('--map-top', `${Math.round(root.getBoundingClientRect().top + scrollY)}px`);
  }
  window.addEventListener('resize', place);
  document.fonts?.ready.then(place);

  function show(next) {
    view = next;
    root.dataset.show = view;
    place();
    tabs.forEach((t) => t.setAttribute('aria-pressed', t.dataset.view === view));
    if (view === 'list') return;
    if (!map) build();
    map.setPanel(view === 'map');
    map.resize();
    refresh();
  }

  /* ---- list → map ---- */
  let lit = null;
  function light(ev) {
    if (view !== 'both') return;
    const summary = ev.target.closest('summary');
    const section = summary?.parentElement;
    const item = ev.target.closest('[data-book]');
    const over = item ?? (section?.querySelector('[data-book]') ? summary : null);
    if (over === lit) return;
    lit = over;
    if (item) map.highlight(indexOf.has(item) ? [indexOf.get(item)] : null);
    else if (over) map.highlight(Array.from(section.querySelectorAll('[data-book]'), (el) => indexOf.get(el)).filter((i) => i !== undefined));
    else map.highlight(null);
  }
  function unlight() {
    lit = null;
    map?.highlight(null);
  }
  list.addEventListener('mouseover', light);
  list.addEventListener('focusin', light);
  list.addEventListener('mouseleave', unlight);

  /* ---- map → list ---- */
  function jump(i) {
    const { el } = books[i];
    const section = el.closest('details');
    if (section) section.open = true;
    el.scrollIntoView({ block: 'center' });
    list.querySelectorAll('.jumped').forEach((o) => o.classList.remove('jumped'));
    el.classList.add('jumped');
    lit = el;
    map.highlight([i]);
    setTimeout(() => {
      el.classList.remove('jumped');
      // Bring the rest of the map back, unless the list has the mouse by now.
      if (lit === el && !el.matches(':hover')) unlight();
    }, 2500);
  }

  tabs.forEach((t) => t.addEventListener('click', () => {
    unlight();
    show(t.dataset.view);
    try { localStorage.setItem(key, view); } catch {}
  }));
  try {
    const saved = localStorage.getItem(key);
    if (VIEWS.includes(saved)) view = saved;
  } catch {}
  show(view);
}

/** What the map's panel says about a book: a copy of its row, then `where`. */
export function describeRow(row, where) {
  const copy = document.createElement('div');
  copy.className = 'copy';
  const title = document.createElement('strong');
  title.textContent = row.querySelector('.title').textContent;
  const author = document.createElement('div');
  author.textContent = row.querySelector('.author').textContent;
  const state = row.querySelector('.state-label').cloneNode(true);
  const links = document.createElement('p');
  links.className = 'map-links';
  links.append(...Array.from(row.querySelectorAll('.book-links > *'), (n) => n.cloneNode(true)));
  copy.append(title, author, state, links);
  const p = document.createElement('p');
  p.className = 'where';
  p.textContent = where.join(' · ');
  return [copy, p];
}

/** The small version of a cover: Amazon and Open Library size them by name. */
export function smallCover(src) {
  if (src.includes('covers.openlibrary.org')) return src.replace(/-L\.jpg$/, '-M.jpg');
  if (src.includes('/images/P/')) return src.replace('_SCLZZZZZZZ_', '_SCMZZZZZZZ_');
  return src.replace(/(\._[^/]*_)?\.jpg$/, '._SY160_.jpg');
}
