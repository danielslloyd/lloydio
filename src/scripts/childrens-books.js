// /books/childrens. Each book is one server-rendered <li data-book="index">;
// the map takes positions and covers from the JSON in #kid-data, in the same
// order, and its panel copies the <li>, so there is one copy of every book's
// text and links.
import { setupBookViews } from './book-views.js';

const data = JSON.parse(document.getElementById('kid-data').textContent);
const sheet = (n) => `/covers/childrens/${n}.webp`;

setupBookViews({
  key: 'kids-view',
  load: () => ({
    clusters: data.clusters,
    books: data.books.map(([x, y, cluster, themes, cover], i) => {
      const el = document.querySelector(`.kid-section [data-book="${i}"]`);
      return {
        x, y, cluster, themes, el, on: true,
        title: el.querySelector('.title').firstChild.textContent,
        cover: cover ? { src: sheet(cover[0]), small: sheet(`${cover[0]}-s`), crop: cover.slice(1), sheet: [1800, 2400] } : null,
      };
    }),
  }),
  describe(b) {
    const copy = document.createElement('div');
    copy.className = 'copy';
    copy.append(...Array.from(b.el.querySelector('.body').childNodes, (n) => n.cloneNode(true)));
    const where = document.createElement('p');
    where.className = 'where';
    where.textContent = [data.clusters[b.cluster].name, ...b.themes.map((t) => data.themes[t])].join(' · ');
    return [copy, where];
  },
});
