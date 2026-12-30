// Library catalog lookups for scripts/check-libraries.mjs. No imports, so the
// same code also runs inside a browser page (some networks can only reach the
// catalogs that way).

const words = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

// Title without subtitle or "(Series, #1)" tags; a leading article is ignored.
export const mainTitle = (t) => String(t).replace(/\s*[([][^)\]]*[)\]]/g, '').split(/:\s/)[0].trim();
const titleKey = (t) => words(mainTitle(t)).join('').replace(/^the/, '');
const surname = (author) =>
  words(String(author || '').split(',')[0].replace(/\b(Jr|Sr|I{2,3})\.?$/i, '')).pop() || '';

// Same main title, and the first author's surname among the listed creators.
export function sameBook(book, title, creators) {
  const name = surname(book.author);
  // Catalogs punctuate subtitles differently ("Targeted Beirut : the 1983…"
  // vs "Targeted: Beirut — The 1983…"), so a long shared opening also counts.
  const start = (t) => words(t).join('').slice(0, 24);
  const sameTitle = titleKey(title) === titleKey(book.title) || (start(title).length === 24 && start(title) === start(book.title));
  return sameTitle && (!name || creators.flatMap(words).includes(name));
}

async function getJson(url, init = {}) {
  const res = await fetch(url, {
    ...init,
    headers: { Accept: 'application/json', ...init.headers },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const phrase = (b) => `${mainTitle(b.title)} ${surname(b.author)}`.trim();
const query = (b) => encodeURIComponent(phrase(b));

export function parseOverdrive(data, book, lib) {
  if (!Array.isArray(data.items)) throw new Error('unexpected OverDrive response');
  return data.items
    .filter((i) => i.isOwned && ['ebook', 'audiobook'].includes(i.type?.id))
    .filter((i) => !i.languages?.length || i.languages.some((l) => l.id === 'en'))
    .filter((i) => sameBook(book, i.title, (i.creators || []).map((c) => c.name)))
    .map((i) => ({
      library: lib.name,
      format: i.type.id,
      available: i.isAvailable === true,
      ...(!i.isAvailable && i.estimatedWaitDays ? { waitDays: i.estimatedWaitDays } : {}),
      url: `https://${lib.slug}.overdrive.com/media/${i.id}`,
    }));
}

const BIBLIO_FORMATS = { BK: 'book', LPRINT: 'book', PAPERBACK: 'book', EBOOK: 'ebook', EAUDIOBOOK: 'audiobook', BOOK_CD: 'audiobook', AB: 'audiobook' };

export function parseBibliocommons(data, book, lib) {
  if (!data.catalogSearch) throw new Error('unexpected BiblioCommons response');
  return Object.values(data.entities?.bibs || {})
    .filter((b) => BIBLIO_FORMATS[b.briefInfo?.format])
    .filter((b) => !b.briefInfo.primaryLanguage || b.briefInfo.primaryLanguage === 'eng')
    .filter((b) => sameBook(book, b.briefInfo.title, b.briefInfo.authors || []))
    .map((b) => ({
      library: lib.name,
      format: BIBLIO_FORMATS[b.briefInfo.format],
      available: b.availability?.statusType === 'AVAILABLE' && !b.availability.libraryUseOnly,
      url: `https://${lib.slug}.bibliocommons.com/v2/record/${b.id}`,
    }));
}

// LS2 PAC (The Library Corporation): JSON search, then a second call with the
// items' barcodes for live status.
const ls2Format = (f) => (/video|dvd|blu-?ray|music|kit/i.test(f) ? null : /audio|on cd/i.test(f) ? 'audiobook' : /e-?book/i.test(f) ? 'ebook' : /book|print/i.test(f) ? 'book' : null);

async function ls2(book, lib) {
  const post = (path, body) =>
    getJson(lib.url + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const found = await post('/search', {
    searchTerm: phrase(book), hitsPerPage: 24, startIndex: 0, sortCriteria: 'Relevancy',
    facetFilters: [], branchFilters: [], audienceCharacteristicsFilters: [], addToHistory: false,
  });
  if (!Array.isArray(found.resources)) throw new Error('unexpected LS2 response');
  const hits = found.resources
    .filter((r) => ls2Format(r.format || '') && sameBook(book, r.shortTitle, [r.shortAuthor]))
    .map((r) => ({ ...r, items: (r.holdingsInformations || []).filter((h) => h.barcode && !h.hideFromPublic) }))
    .filter((r) => r.items.length);
  if (!hits.length) return [];
  const status = await post('/availability', hits.flatMap((r) => r.items.map((h) => ({ resourceId: r.id, itemIdentifier: h.barcode }))));
  if (!Array.isArray(status.itemAvailabilities)) throw new Error('unexpected LS2 availability');
  return hits.map((r) => ({
    library: lib.name,
    format: ls2Format(r.format),
    available: status.itemAvailabilities.some((a) => a.resourceId === r.id && a.available && !a.nonCirculating && !a.onOrder),
    url: `${lib.url}/#/resource/${r.id}`,
  }));
}

// SirsiDynix Enterprise: the results page is HTML; live counts come from the
// call that page makes for itself. A search with exactly one hit redirects to
// the item page, which sits behind a bot check: that redirect is not followed,
// and the copy is reported as `available: null` (there, status unknown).
const unescapeHtml = (s) =>
  s.replace(/<[^>]+>/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const enterpriseFormat = (f) => (/audio disc|audiobook|sound/i.test(f) ? 'audiobook' : /^(books?|large print|paperback)/i.test(f) ? 'book' : null);

export function parseEnterprise(html, book) {
  const cells = html.split(/<div id="results_bio\d+"/).slice(1);
  if (!cells.length && !/no results|did not match|0 results/i.test(html)) throw new Error('unexpected Enterprise page');
  return cells
    .map((c) => ({
      title: unescapeHtml((c.match(/title="([^"]*)"[^>]*id="detailLink/) || [])[1] || ''),
      author: unescapeHtml((c.match(/displayElementText[^>]*INITIAL_AUTHOR_SRCH">([\s\S]*?)<\/div>/) || [])[1] || ''),
      format: enterpriseFormat(unescapeHtml((c.match(/class="formatText">([^<]*)</) || [])[1] || '')),
      id: (c.match(/id="availableNumber(\d+)"/) || [])[1],
    }))
    .filter((c) => c.id && c.format && sameBook(book, c.title, [c.author]));
}

async function enterprise(book, lib) {
  const page = `${lib.url}/search/results?qu=${query(book)}&te=ILS`;
  const res = await fetch(page, { redirect: 'manual', credentials: 'include', signal: AbortSignal.timeout(20000) });
  if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) {
    return [{ library: lib.name, format: 'item', available: null, url: page }];
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();
  const hits = parseEnterprise(html, book);
  if (!hits.length) return [];
  const url = (html.match(/url='([^']*:loadavailability\/[^']*)'/) || [])[1];
  const token = (html.match(/sdcsrf=([0-9a-f-]{36})/) || [])[1];
  if (!url || !token) throw new Error('no availability call on the page');
  const cookie = (res.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
  const counts = await getJson(url.replace(/&sdcsrf=[^&]*/, ''), {
    method: 'POST', credentials: 'include',
    headers: { sdcsrf: token, 'X-Requested-With': 'XMLHttpRequest', ...(cookie ? { Cookie: cookie } : {}) },
  });
  return hits.map((h) => ({
    library: lib.name,
    format: h.format,
    available: counts.some((c) => c.titleId === h.id && Number(c.availableCount) > 0),
    url: `${lib.url}/search/detailnonmodal/ent:$002f$002fSD_ILS$002f0$002fSD_ILS:${h.id}/one`,
  }));
}

const ADAPTERS = {
  ls2,
  enterprise,
  overdrive: async (b, lib) =>
    parseOverdrive(await getJson(`https://thunder.api.overdrive.com/v2/libraries/${lib.slug}/media?query=${query(b)}&perPage=24`), b, lib),
  bibliocommons: async (b, lib) =>
    parseBibliocommons(await getJson(`https://gateway.bibliocommons.com/v2/libraries/${lib.slug}/bibs/search?query=${query(b)}&searchType=smart`), b, lib),
};

// One book across the libraries, in order. A `fallback` library is asked only
// when the ones before it don't have the book at all.
export async function checkBook(book, libraries) {
  const copies = [];
  for (const lib of libraries) {
    if (lib.fallback && copies.length) continue;
    copies.push(...(await ADAPTERS[lib.type](book, lib)));
  }
  return summarize(copies);
}

export const knownType = (t) => Object.hasOwn(ADAPTERS, t);

// Available first, then unknown, then the shortest wait; one line per library
// and format.
export function summarize(copies) {
  const rank = (c) => (c.available === null ? 1 : c.available ? 2 : 0);
  const sorted = [...copies].sort((a, b) => rank(b) - rank(a) || (a.waitDays ?? 999) - (b.waitDays ?? 999));
  const seen = new Set();
  const best = sorted.filter((c) => {
    const k = `${c.library}|${c.format}`;
    return !seen.has(k) && seen.add(k);
  });
  return { available: best.some((c) => c.available === true), copies: best };
}
