import data from '../data/book-map.json';

// Where each book sits on the My Books map (src/data/book-map.json; positions
// computed by scripts/book-map.py).
interface Entry {
  cluster: string;
  themes: string[];
  pos?: number[];
}
interface Spot {
  cluster: number;
  themes: string[];
  pos: number[];
}
type Book = { id: string; data: { author?: string } };

const entries = data.books as Record<string, Entry>;
export const clusters = data.clusters;

const clusterIndex = (name: string) => {
  const k = clusters.findIndex((c) => c.name === name);
  if (k < 0) throw new Error(`Unknown cluster in book-map.json: ${name}`);
  return k;
};

const frequency = new Map<string, number>();
for (const e of Object.values(entries)) for (const t of e.themes) frequency.set(t, (frequency.get(t) ?? 0) + 1);
const rarity = (t: string) => Math.log(Object.keys(entries).length / frequency.get(t)!);

/**
 * Spots for the given books, by id. A book with themes but no position goes
 * between its three closest matches. A book added on the site has no entry
 * yet, so it goes beside the same author's other book, or is left off.
 */
export function placeBooks(books: Book[]): Map<string, Spot> {
  const spots = new Map<string, Spot>();
  const fixed = Object.values(entries).filter((e) => e.pos);
  const byAuthor = new Map<string, Spot>();
  const beside = ([x, y]: number[], n: number) => {
    const at = (v: number, d: number) => Math.min(1, Math.max(0, v + d));
    return [at(x, 0.018 * Math.cos(n * 2.4)), at(y, 0.028 * Math.sin(n * 2.4))];
  };

  for (const b of books) {
    const e = entries[b.id];
    if (!e) continue;
    let pos = e.pos;
    if (!pos) {
      const score = (o: Entry) =>
        o.themes.reduce((sum, t) => sum + (e.themes.includes(t) ? rarity(t) : 0), 0) + (o.cluster === e.cluster ? 3 : 0);
      const near = fixed.map((o) => [score(o), o.pos!] as const).sort((a, c) => c[0] - a[0]).slice(0, 3);
      pos = [0, 1].map((k) => near.reduce((sum, [, p]) => sum + p[k], 0) / near.length);
    }
    const spot = { cluster: clusterIndex(e.cluster), themes: e.themes, pos };
    spots.set(b.id, spot);
    if (b.data.author && !byAuthor.has(b.data.author)) byAuthor.set(b.data.author, spot);
  }
  let n = 0;
  for (const b of books) {
    const twin = !spots.has(b.id) && b.data.author ? byAuthor.get(b.data.author) : undefined;
    if (twin) spots.set(b.id, { ...twin, pos: beside(twin.pos, n++) });
  }
  return spots;
}
