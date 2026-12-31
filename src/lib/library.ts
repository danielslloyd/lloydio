// Which to-read books a local library has in print. The data is written by
// scripts/check-libraries.mjs; this only turns it into an icon state.
import data from '../data/library-availability.json';

export interface LibraryCopy {
  library: string; // a name in src/data/libraries.json
  url: string;
  title?: string; // says it better than the default
}
// undefined = not checked yet, null = not in any catalog.
export type LibraryResult = LibraryCopy | null | undefined;

const books = data.books as unknown as Record<string, LibraryCopy | null>;

export const libraryFor = (id: string): LibraryResult => books[id];

export function libraryView(r: LibraryResult) {
  if (r) return { kind: r.library.toLowerCase(), url: r.url, title: r.title ?? `In the ${r.library} library catalog (checked ${data.checked})` };
  return {
    kind: null,
    url: null,
    title: r === null ? `Not in the library catalogs (checked ${data.checked})` : 'Library: not checked yet',
  };
}
