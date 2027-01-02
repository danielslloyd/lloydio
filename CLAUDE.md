# lloydio — guide for agents

Personal site (Astro, static) + capture pipeline + BacklogCast podcast
pipeline. Read `README.md` for the human-facing overview and
`docs/BACKLOGCAST.md` for the podcast contract.

## Map

Curated content is **consolidated into single files**; streaming/machine-written
content stays **per-file**.

- `src/content/notes/` — the dump + one-offs (per-file). Frontmatter flags:
  `inbox` (unprocessed), `draft` (owner-mode only), `source`
  (capture|keep|manual), tag `podcast` (queued for narration). The
  `process-inbox` skill files these into the consolidated docs below and
  deletes the note.
- `src/content/docs/` — the curated category docs: `commonplace.md`,
  `beautiful.md`, `infographics.md`. **One editable markdown file per
  category**; rendered by `src/components/CategoryDoc.astro` at
  `/commonplace` etc.
- `src/content/books.yaml` — book reading list, one file (`file()` loader).
  Each entry needs a unique `id`. Rendered by `src/pages/books.astro`.
- `src/content/drafts.yaml` — owner-only triage bucket (held-back/unsorted
  items, `category` per row); shown only in `DRAFTS=1` builds under each
  category doc.
- `src/content/articles/` — article reading list; **written by
  BacklogCast via `/api/episode`, don't hand-edit bodies** (frontmatter tweaks like
  `status: read` are fine).
- `src/content/essays/` — long-form writing (per-file).
- `pipeline/backlogcast.mjs` — podcast queue viewer. Narration runs on the
  owner's desktop (BacklogCast + Henty), which writes back through
  `functions/api/episode.js` (mp3 → R2 `AUDIO` binding, article → git).
- `src/data/to-read.json` — order of the to-read list, top first, with a
  `predicted` rating per book (Claude's first-pass estimate). Rewritten by
  `/api/books` (`order`) when rows are dragged in owner mode; books missing
  from it show on top. `owned: [book, audiobook]` in `books.yaml` outlines the
  Amazon / Audible icon.
- `src/data/book-map.json` — the map view on `/books`: each book's `cluster`,
  `themes` (tagged by Claude) and `pos`, by book id, drafts included. The map
  itself is shared with Children's Books (`src/components/BookMap.astro`,
  `src/scripts/book-map.js`). When you add books, add a `cluster` and `themes`
  from the existing ones and omit `pos`: `src/lib/book-map.ts` places them.
  Books with no entry sit beside the same author's, or stay off the map.
  `scripts/book-map.py` redoes the whole layout.
- `scripts/check-libraries.mjs` (catalog code in `_libraries.mjs`) — is each published book in a local library's
  catalog in print (not CD/ebook, checked out is fine) →
  `src/data/library-availability.json` (owner-mode icon: light green Cobb, dark green Smyrna, gray neither). Libraries
  are configured in `src/data/libraries.json`.
- `src/data/childrens-books.json` — the `/books/childrens` sub-tab
  (`src/pages/books/childrens.astro`; tabs in `src/components/BookTabs.astro`).
  The map itself is shared: `src/components/BookMap.astro` (markup, styles) +
  `src/scripts/book-map.js` (data shape documented at the top), and so is the
  list / map / both switch (`BookViews.astro`, `src/scripts/book-views.js`).
  The list is grouped by cluster, in the My Books table (`BookTable.astro`,
  `BookRow.astro` with `childrens`: no "reading" status). Every book needs a
  unique, permanent `id`: owner-mode ratings, read state and owned editions
  are saved by it to `src/data/childrens-status.json`
  (`functions/api/childrens-books.js`). The page script is `src/scripts/childrens-books.js`. It uses each book's `cluster`,
  `themes`, `pos` and `cover`, precomputed in the owner's "Book map" artifact;
  a new book needs those fields too (`cover` can be an image URL). Cluster labels: `childrens-clusters.json`;
  cover sheets: `public/covers/childrens/`.
  Copied by hand from the owner's private sheet, so sheet edits don't sync.
  This repo is public: never add who a book is for, children's names or ages,
  or notes addressed to the family. Library links render in owner mode only.
- ThriftBooks icon (both book lists): `thriftbooks` holds the work page
  (`/w/<slug>/<id>/`), in `links` in `books.yaml` and beside `amazon` in
  `childrens-books.json`. Books without one get a gray search link
  (`src/lib/thriftbooks.js`). To find a page, open
  `thriftbooks.com/browse/?b.search=<ISBN-10>`: it redirects to the book. Slugs
  can be odd or in another language; the id is what counts.
- `functions/api/reading.js` — owner-mode "add URL" for `/feed`; commits a
  podcast-tagged note (shared note builder: `functions/_note.js`).
- `functions/api/capture.js` — Cloudflare Pages Function; commits captures.
- `functions/api/books.js` + `functions/_bookmeta.js` — owner-mode book
  writes, incl. `add` (Amazon link → entry). Unreadable links are queued as
  draft inbox notes tagged `book` + a status (+ `draft` if added from the
  drafts box); they are filed into `books.yaml` by running `process-inbox` in
  a Claude session (no automated Claude job — it would need paid API access).
  Draft rows also get **clean up** (`search` → pick one → `replace`): up to 10
  listings from Open Library (print; ISBN-10 = ASIN) + Audible's catalog API
  (audiobooks; authors vs narrators), since Amazon blocks automated search.
- `functions/api/suggest.js` (public) + `functions/api/suggestions.js` (owner) —
  the suggestion box on every public page (wording per page:
  `src/data/suggest-kinds.js`) and its review list on
  `/inbox`. Data (names, IPs, device ids) lives only in the D1 database
  `SUGGESTIONS_DB`: never commit it. Setup and details: `docs/SUGGESTIONS.md`.
- `public/feedback.js` + `functions/api/feedback.js` — the owner's feedback box
  (drafts pages, games, self-hosted apps); each note starts a Claude thread, in
  the project `src/data/feedback-projects.js` gives for that page.
  Screenshots live only in D1. Details: `docs/FEEDBACK.md`.
- `src/data/apps.js` — the `/apps` list (built-in tools, games, self-hosted
  tools). `drafts: true` hides an entry outside owner mode. Games are GitHub
  Pages project sites served at `/apps/<slug>/` by
  `functions/apps/[[path]].js` (slug → repo in `REPOS`).
- `functions/api/canyon-planes.js` — speed and bank rate per plane in Canyon Flight:
  anyone reads, the owner sets them with sliders in the game on drafts. In D1, not git.
- `functions/api/canyon-flights.js` — Canyon Flight's scores and ghosts of the day: recorded
  flights, whose time and score are worked out on the server. In D1, never in git. The owner
  can remove a flight from the Scores list on drafts.
- `scripts/ingest-keep.mjs`, `scripts/inbox.mjs` — ingestion + inbox listing.

## Commands

```sh
npm run dev          # local dev (no search index)
npm run build        # must pass before committing content/schema changes
DRAFTS=1 npm run build   # owner-mode build (drafts + edit links)
npm run inbox        # list unprocessed notes (--json for machines)
npm run ingest-keep -- <Takeout/Keep dir>
npm run backlogcast               # show the podcast queue
```

## Skills

- `process-inbox` — triage the note dump into the consolidated category
  docs / `books.yaml` / `drafts.yaml`, deleting each note once filed.
  Follow it exactly (no invented links, park-when-unsure in drafts.yaml).
- `ingest-keep` — import a Google Keep export.
- `cite-quote` — quote in → paste-ready entry for `docs/quotes.md` (newest
  at the top): checks wording + attribution against real sources, finds a
  missing author, flags misattributions, fullest citation the evidence allows.

## Conventions

- Content schema lives in `src/content.config.ts`; run a build after
  changing any frontmatter shape. Curated = one file (docs/*.md, books.yaml,
  drafts.yaml); streaming = per-file (notes, articles). Don't point machine
  writers at the consolidated files — they'd conflict.
- Slug logic for articles is duplicated in `src/lib/reading.ts`,
  `pipeline/backlogcast.mjs` and `functions/_episodes.js` — keep them in sync.
- Commit messages: `capture:` (machine), `backlogcast:` (machine), `publish:` (scheduled episodes),
  `process:` (inbox triage), `ingest:` (bulk imports).
- Never commit secrets; tokens live in Cloudflare/GitHub settings.
- Owner-mode write endpoints (Pages Functions that back the `DRAFTS=1`
  site, e.g. `functions/api/books.js`) authenticate via the **Cloudflare
  Access JWT** — that deployment sits behind Zero Trust Access, so verify
  the `Cf-Access-Jwt-Assertion` header / `CF_Authorization` cookie against
  the team JWKS instead of requiring a hand-typed token. Don't make
  `CAPTURE_TOKEN` the primary auth for owner-only actions; keep it only as
  a fallback (the public `/api/capture` endpoint isn't behind Access, so it
  still uses the token). Client code shouldn't prompt for a token up front —
  rely on the Access cookie and only fall back on a 401.

## Workflow

- Default to merging finished changes into `master` (open a PR from the working
  branch and merge it) rather than leaving them on a branch, unless told otherwise.
