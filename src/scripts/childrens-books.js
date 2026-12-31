// /books/childrens. The map takes positions and covers from the JSON in
// #kid-data; everything else comes from the book's row in the list, so an
// inline edit made this session shows on the map too.
import { setupBookViews, describeRow } from './book-views.js';

const data = JSON.parse(document.getElementById('kid-data').textContent);
const sheet = (n) => `/covers/childrens/${n}.webp`;
// A cover is a cut from a sheet or, for books added later, an image URL.
// Amazon's and Open Library's have a small version by name.
const image = (c) =>
  typeof c === 'string'
    ? { src: c, small: c.replace('_SCLZZZZZZZ_', '_SCMZZZZZZZ_').replace(/-L\.jpg$/, '-M.jpg') }
    : { src: sheet(c[0]), small: sheet(`${c[0]}-s`), crop: c.slice(1), sheet: [1800, 2400] };

setupBookViews({
  key: 'kids-view',
  load() {
    const rows = new Map(Array.from(document.querySelectorAll('.kid-section [data-book]'), (r) => [r.dataset.book, r]));
    return {
      clusters: data.clusters,
      books: data.books.map(([id, x, y, cluster, themes, cover]) => {
        const el = rows.get(id);
        return {
          x, y, cluster, themes, el, on: true,
          title: el.querySelector('.title').textContent,
          cover: cover ? image(cover) : null,
        };
      }),
    };
  },
  describe(b) {
    const [copy, where] = describeRow(b.el, [data.clusters[b.cluster].name, ...b.themes.map((t) => data.themes[t])]);
    copy.append(b.el.querySelector('.review-body').cloneNode(true));
    return [copy, where];
  },
});

// Owner mode: the ✎ on each row.
if (document.querySelector('.kid-section .row-state')) import('./childrens-owner.js');
