// Public-library availability for the to-read list. The data is written by
// scripts/check-libraries.mjs; this only turns it into an icon state.
import data from '../data/library-availability.json';

export interface LibraryResult {
  available: boolean; // something can be borrowed right now
  copies: LibraryCopy[]; // best first
}
interface LibraryCopy {
  library: string;
  format: string; // 'book' | 'ebook' | 'audiobook' | 'item' (format unknown)
  available: boolean | null; // null = in the catalog, status unknown
  waitDays?: number;
  url: string;
}

const books = data.books as unknown as Record<string, LibraryResult>;

// null = this book hasn't been checked yet.
export const libraryFor = (id: string): LibraryResult | null => books[id] ?? null;

export function libraryView(r: LibraryResult | null) {
  if (!r) return { available: false, url: null, title: 'Library: not checked yet' };
  if (!r.copies.length) return { available: false, url: null, title: 'Library: not in the catalog' };
  const lines = r.copies.map((c) => {
    const wait = c.waitDays ? `, about ${c.waitDays} days' wait` : '';
    if (c.available === null) return `${c.library}: one match, open it to see if it's in`;
    return `${c.library}: ${c.format} ${c.available ? 'available' : `checked out${wait}`}`;
  });
  return {
    available: r.available,
    url: r.copies[0].url,
    title: [...lines, `(checked ${data.checked})`].join('\n'),
  };
}
