#!/usr/bin/env node
// Check public-library availability for every to-read book in books.yaml and
// write src/data/library-availability.json (the green/gray icon on /books).
//
//   node scripts/check-libraries.mjs [--limit N]
//
// Libraries are listed in src/data/libraries.json, e.g.
//   [{ "name": "Springfield", "type": "overdrive", "slug": "springfield" },
//    { "name": "Springfield", "type": "bibliocommons", "slug": "springfield" }]
//
//   overdrive     — ebooks + audiobooks (Libby); slug from <slug>.overdrive.com
//   bibliocommons — the whole catalog, print included; slug from
//                   <slug>.bibliocommons.com
//
// Both are the JSON endpoints the libraries' own sites use; neither needs a
// key, and neither is a documented public API, so they may change. A book
// whose lookup fails keeps its previous result rather than turning gray.

import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import YAML from 'yaml';

const BOOKS = 'src/content/books.yaml';
const LIBRARIES = 'src/data/libraries.json';
const OUT = 'src/data/library-availability.json';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  return titleKey(title) === titleKey(book.title) && (!name || creators.flatMap(words).includes(name));
}

async function getJson(url) {
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'library-availability-check' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const query = (b) => encodeURIComponent(`${mainTitle(b.title)} ${surname(b.author)}`.trim());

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

const ADAPTERS = {
  overdrive: async (b, lib) =>
    parseOverdrive(await getJson(`https://thunder.api.overdrive.com/v2/libraries/${lib.slug}/media?query=${query(b)}&perPage=24`), b, lib),
  bibliocommons: async (b, lib) =>
    parseBibliocommons(await getJson(`https://gateway.bibliocommons.com/v2/libraries/${lib.slug}/bibs/search?query=${query(b)}&searchType=smart`), b, lib),
};

// Available first, then the shortest wait; one line per library and format.
export function summarize(copies) {
  const sorted = [...copies].sort((a, b) => b.available - a.available || (a.waitDays ?? 999) - (b.waitDays ?? 999));
  const seen = new Set();
  const best = sorted.filter((c) => {
    const k = `${c.library}|${c.format}`;
    return !seen.has(k) && seen.add(k);
  });
  return { available: best.some((c) => c.available), copies: best };
}

async function main() {
  const args = process.argv.slice(2);
  const limit = args.includes('--limit') ? Number(args[args.indexOf('--limit') + 1]) : Infinity;
  const libraries = JSON.parse(await readFile(LIBRARIES, 'utf8'));
  if (!libraries.length) throw new Error(`no libraries listed in ${LIBRARIES}`);
  for (const l of libraries) {
    if (!ADAPTERS[l.type] || !/^[a-z0-9-]+$/i.test(l.slug || '') || !l.name) throw new Error(`bad entry in ${LIBRARIES}: ${JSON.stringify(l)}`);
  }

  const all = YAML.parse(await readFile(BOOKS, 'utf8')).filter((b) => b.status === 'to-read' && !b.draft);
  const old = JSON.parse(await readFile(OUT, 'utf8')).books;
  // Carry old results over first; books no longer on the list drop out.
  const books = Object.fromEntries(all.filter((b) => old[b.id]).map((b) => [b.id, old[b.id]]));

  let failed = 0;
  const todo = all.slice(0, limit);
  for (const b of todo) {
    try {
      const copies = [];
      for (const lib of libraries) copies.push(...(await ADAPTERS[lib.type](b, lib)));
      books[b.id] = summarize(copies);
      const state = books[b.id].available ? 'available' : copies.length ? 'checked out' : 'not found';
      console.log(`${state.padEnd(12)} ${b.title}`);
    } catch (e) {
      failed++;
      console.log(`FAILED       ${b.title} (${e.message})`);
    }
    await sleep(400);
  }

  if (failed === todo.length) throw new Error('every lookup failed; nothing written');
  const checked = new Date().toLocaleDateString('en-CA');
  await writeFile(OUT, JSON.stringify({ checked, books }, null, 1) + '\n');
  const green = Object.values(books).filter((r) => r.available).length;
  console.log(`\n${green} of ${all.length} available now; ${failed} failed (kept their old result).`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
