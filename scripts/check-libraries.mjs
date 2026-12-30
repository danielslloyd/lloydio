#!/usr/bin/env node
// Check public-library availability for every to-read book in books.yaml and
// write src/data/library-availability.json (the green/gray icon on /books).
//
//   node scripts/check-libraries.mjs [--limit N]
//
// Libraries are listed in src/data/libraries.json and asked in order; one with
// "fallback": true is asked only if the earlier ones don't have the book.
//
//   ls2           — LS2 PAC catalogs (url)
//   enterprise    — SirsiDynix Enterprise catalogs (url, up to /default)
//   overdrive     — ebooks + audiobooks, Libby (slug from <slug>.overdrive.com)
//   bibliocommons — slug from <slug>.bibliocommons.com
//
// These are the calls the catalogs' own pages make, not documented APIs, so
// they may change. A book whose lookup fails keeps its previous result.

import { readFile, writeFile } from 'node:fs/promises';
import YAML from 'yaml';
import { checkBook, knownType } from './_libraries.mjs';

const BOOKS = 'src/content/books.yaml';
const LIBRARIES = 'src/data/libraries.json';
const OUT = 'src/data/library-availability.json';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const args = process.argv.slice(2);
  const limit = args.includes('--limit') ? Number(args[args.indexOf('--limit') + 1]) : Infinity;
  const libraries = JSON.parse(await readFile(LIBRARIES, 'utf8'));
  if (!libraries.length) throw new Error(`no libraries listed in ${LIBRARIES}`);
  for (const l of libraries) {
    if (!knownType(l.type) || !l.name || !(l.url || l.slug)) throw new Error(`bad entry in ${LIBRARIES}: ${JSON.stringify(l)}`);
  }

  const all = YAML.parse(await readFile(BOOKS, 'utf8')).filter((b) => b.status === 'to-read' && !b.draft);
  const old = JSON.parse(await readFile(OUT, 'utf8')).books;
  // Carry old results over first; books no longer on the list drop out.
  const books = Object.fromEntries(all.filter((b) => old[b.id]).map((b) => [b.id, old[b.id]]));

  let failed = 0;
  const todo = all.slice(0, limit);
  for (const b of todo) {
    try {
      const r = (books[b.id] = await checkBook(b, libraries));
      const state = r.available ? 'available' : !r.copies.length ? 'not found' : r.copies[0].available === null ? 'unknown' : 'checked out';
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

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
