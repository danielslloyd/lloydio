// /books. The map takes positions from the JSON in #book-map-data. Title,
// author, cover, rating and links come from the book's row in the list, so an
// inline edit made this session shows on the map too.
import { setupBookViews } from './book-views.js';

const data = JSON.parse(document.getElementById('book-map-data').textContent);

// Amazon's image host resizes by name: x.jpg → x._SY160_.jpg.
const small = (src) =>
  src.includes('/images/P/') ? src : src.replace(/(\._[^/]*_)?\.jpg$/, '._SY160_.jpg');

setupBookViews({
  key: 'books-view',
  // Runs the first time a map is shown, so the list alone doesn't load its covers.
  load() {
    const rows = new Map(Array.from(document.querySelectorAll('.book-table .book-row[data-book]'), (r) => [r.dataset.book, r]));
    const books = [];
    for (const [id, x, y, cluster, themes] of data.books) {
      const el = rows.get(id);
      if (!el) continue;
      const src = el.querySelector('.cover-image')?.src;
      books.push({
        x, y, cluster, themes, el, on: true,
        title: el.querySelector('.title').textContent,
        author: el.querySelector('.author').textContent,
        cover: src ? { src, small: small(src) } : null,
      });
    }
    return { clusters: data.clusters, books };
  },
  describe(b) {
    const copy = document.createElement('div');
    copy.className = 'copy';
    const title = document.createElement('strong');
    title.textContent = b.title;
    const author = document.createElement('div');
    author.textContent = b.author;
    const state = b.el.querySelector('.state-label')?.cloneNode(true) ?? '';
    const links = document.createElement('p');
    links.className = 'map-links';
    links.append(...Array.from(b.el.querySelectorAll('.book-links > *'), (n) => n.cloneNode(true)));
    copy.append(title, author, state, links);
    const where = document.createElement('p');
    where.className = 'where';
    where.textContent = [data.clusters[b.cluster].name, ...b.themes].join(' · ');
    return [copy, where];
  },
});
