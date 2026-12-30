// Library catalog lookups for scripts/check-libraries.mjs: does a library own
// a physical copy (print, not CD or ebook)? No imports, so the same code also
// runs inside a browser page (some networks can only reach the catalogs that way).

const words = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/ł/g, 'l') // the one common letter NFD leaves whole (Miłosz)
    .replace(/[’']/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

// Drop "(Series, #1)" and "[large print]" tags, then split off the subtitle.
const untag = (t) => String(t).replace(/\s*[([][^)\]]*[)\]]/g, '').trim();
const mainTitle = (t) => untag(t).split(/\s*:\s/)[0].trim();
const subtitle = (t) => untag(t).split(/\s*:\s/).slice(1).join(' ');
// Listings drop or add a leading article ("Hobbit, a Wardrobe…").
const titleKey = (t) => {
  const w = words(mainTitle(t));
  return (w.length > 1 && /^(the|an?)$/.test(w[0]) ? w.slice(1) : w).join('');
};
const surname = (author) =>
  words(String(author || '').split(',')[0].replace(/\b(Jr|Sr|I{2,3})\.?$/i, '')).pop() || '';

const SMALL = new Set(['a', 'an', 'and', 'the', 'of', 'in', 'on', 'to', 'for', 'from', 'his', 'her', 'with']);
// Catalog searches read these as operators ("God Is Not Great").
const searchTitle = (t) => mainTitle(t).replace(/\b(and|or|not)\b/gi, ' ').replace(/\s+/g, ' ').trim();
const oneWord = (t) => words(mainTitle(t)).length === 1;

// Same title, and the first author's surname among the listed creators.
export function sameBook(book, title, creators) {
  const name = surname(book.author);
  const listed = creators.flatMap(words);
  // A record with no author at all must match on the long opening below.
  if (name && listed.length && !listed.includes(name)) return false;
  // Volumes of one work ("1889-1939" vs "1939-45") share everything but years.
  const span = (t) => (String(t).match(/\b(1\d{3}|20\d\d)\s*[-–]\s*\d{2,4}\b/) || [])[1];
  if (span(title) && span(book.title) && span(title) !== span(book.title)) return false;
  if ((listed.length || !name) && titleKey(title) === titleKey(book.title)) {
    // One author can have two books called "Paul"; then the subtitles decide.
    const mine = words(subtitle(book.title)).filter((w) => !SMALL.has(w));
    const theirs = words(subtitle(title));
    return !(oneWord(book.title) && mine.length && theirs.length) || mine.some((w) => theirs.includes(w));
  }
  // Catalogs punctuate subtitles differently ("Targeted Beirut : the 1983…"
  // vs "Targeted: Beirut — The 1983…"), so a long shared opening also counts.
  const start = (t) => words(t).join('').slice(0, 24);
  return start(title).length === 24 && start(title) === start(book.title);
}

// LS2 PAC (The Library Corporation): JSON search.
const LS2_BOOK = /^(book|large print|paperback|hardcover|oversize.*)$/i;

async function ls2(book, lib) {
  // Adding the author can hide a title with small words in it ("God Is Not
  // Great"), so a miss is tried once more by title alone.
  for (const term of [`${searchTitle(book.title)} ${surname(book.author)}`.trim(), mainTitle(book.title)]) {
    const res = await fetch(`${lib.url}/search`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        searchTerm: term, hitsPerPage: 24, startIndex: 0, sortCriteria: 'Relevancy',
        facetFilters: [], branchFilters: [], audienceCharacteristicsFilters: [], addToHistory: false,
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { resources } = await res.json();
    if (!Array.isArray(resources)) throw new Error('unexpected LS2 response');
    const hit = resources.find(
      (r) => LS2_BOOK.test(r.format || '') && !r.downloadable && r.holdingsInformations?.length && sameBook(book, r.shortTitle, [r.shortAuthor])
    );
    if (hit) return `${lib.url}/#/resource/${hit.id}`;
  }
  return null;
}

// SirsiDynix Enterprise: title + author search limited to books. A search with
// exactly one hit redirects to the item page, which sits behind a bot check;
// that redirect is not followed. Matching is fuzzy ("Brom" also finds
// "Broadbent"), so a lone unseen hit is confirmed against the ordinary results
// list for the author, or for the title.
const unescapeHtml = (s) =>
  s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

export function parseEnterprise(html, book) {
  const cells = html.split(/<div id="results_bio\d+"/).slice(1);
  if (!cells.length && !/no results found/i.test(html)) throw new Error('unexpected Enterprise page');
  return cells
    .map((c) => ({
      title: unescapeHtml((c.match(/title="([^"]*)"[^>]*id="detailLink/) || [])[1] || ''),
      author: unescapeHtml((c.match(/displayElementText[^>]*INITIAL_AUTHOR_SRCH">([^<]*)</) || [])[1] || ''),
      id: (c.match(/id="availableNumber(\d+)"/) || [])[1],
    }))
    .filter((c) => c.id && sameBook(book, c.title, [c.author]));
}

async function enterprise(book, lib) {
  // One page of results: matching entries, or 'one' for a lone unseen hit.
  const search = async (fields) => {
    const page = `${lib.url}/search/results?${fields.map((f) => `qu=${encodeURIComponent(f)}`).join('&')}&te=ILS&lm=BOOK`;
    const res = await fetch(page, { redirect: 'manual', signal: AbortSignal.timeout(20000) });
    if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) return { page, one: true, hits: [] };
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();
    return { page, one: false, hits: parseEnterprise(html, book) };
  };
  const item = (r) => `${lib.url}/search/detailnonmodal/ent:$002f$002fSD_ILS$002f0$002fSD_ILS:${r.hits[0].id}/one`;

  const title = `TITLE=${searchTitle(book.title)}`;
  const author = `AUTHOR=${words(String(book.author || '').split(',')[0]).filter((w) => w.length > 1).join(' ')}`;
  const both = await search([title, ...(surname(book.author) ? [`AUTHOR=${surname(book.author)}`] : [])]);
  if (both.hits.length) return item(both);
  if (!both.one) return null;
  const lists = [];
  for (const field of surname(book.author) ? [author, title] : [title]) {
    const list = await search([field]);
    if (list.hits.length) return item(list);
    lists.push(list);
  }
  // Every list was that same lone hit: nothing else it could be.
  return lists.every((l) => l.one) ? both.page : null;
}

const ADAPTERS = { ls2, enterprise };
export const knownType = (t) => Object.hasOwn(ADAPTERS, t);

// The first library that has the book, or null if none does.
export async function checkBook(book, libraries) {
  for (const lib of libraries) {
    const url = await ADAPTERS[lib.type](book, lib);
    if (url) return { library: lib.name, url };
  }
  return null;
}
