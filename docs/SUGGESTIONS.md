# Suggestion box

Visitors press **Suggest a book**, **a quote**, **an episode**… (every page of lloyd.studio; not the games
under `/apps/<slug>/`, which are separate sites) and send a name, a link or
text, and an optional comment. The wording and the kind saved follow the page:
`src/data/suggest-kinds.js`. Dan reviews them on
[drafts.lloyd.studio/inbox](https://drafts.lloyd.studio/inbox): add a book to to-read,
mark anything else done, dismiss it, or name the device. Nothing is published until it's added.

Suggestions hold names and IP addresses, so they live in a private Cloudflare
D1 database. **Never commit them: this repo is public.** Adding a book commits
only the book (or, for a link that can't be read, the link).

| piece | file |
| --- | --- |
| button + form | `src/components/SuggestBox.astro`, `src/scripts/suggest.js` |
| public endpoint | `functions/api/suggest.js` |
| owner inbox | `src/components/Suggestions.astro`, `src/scripts/suggestions.js` |
| owner endpoint | `functions/api/suggestions.js` |
| tables, shared helpers | `functions/_suggestions.js` |

## Setup (done 2026-12-31)

The button stays hidden until all of this is in place. Everything is on
Cloudflare's free plan.

1. **Database.** [Cloudflare dashboard](https://dash.cloudflare.com) → Storage &
   databases → D1 SQL database → Create Database. Name it `lloydio-suggestions`.
   Leave it empty; the site creates its own tables.
2. **Turnstile widget.** Dashboard → Turnstile → Add widget. Hostname
   `lloyd.studio`, mode *Managed*. Copy the site key and the secret key.
3. **Public project** (the one serving lloyd.studio). Workers & Pages → the
   project → Settings, *Production*:
   - Bindings → Add → D1 database: variable name `SUGGESTIONS_DB`, database
     `lloydio-suggestions`.
   - Variables and Secrets → Add: `TURNSTILE_SITE_KEY` = the site key (text),
     `TURNSTILE_SECRET_KEY` = the secret key (type Secret).
4. **Owner project** (drafts.lloyd.studio): add the same `SUGGESTIONS_DB`
   binding. It needs no Turnstile keys.
5. **Redeploy both**: Deployments → latest → ⋯ → Retry deployment. Settings
   apply only to new deployments.

Check: open lloyd.studio, send yourself a test, then find it on the owner
site's `/inbox`.

## How it behaves

- **Spam:** Turnstile, a hidden trap field, and limits of 10 an hour and 30 a
  day per IP (per /64 for IPv6), 300 a day overall. The limits are at the top of
  `functions/api/suggest.js`.
- **Devices:** a random ID in an HttpOnly cookie (`lloydio_device`), renewed for
  400 days on each suggestion. Clearing cookies, private browsing or another
  browser makes a new one. No fingerprinting.
- **Erasing:** dismissed and added suggestions stay in the database under *show
  handled*, where each can be deleted for good.
