# Feedback box

On drafts.lloyd.studio, the games under `/apps/<slug>/` and the self-hosted
apps, a **feedback** button opens a note form. Sending a note starts a thread in
the Lloydio project on Claude, which acts on it right away. Only the owner sees
the button, and only the owner's login can send.

| piece | file |
| --- | --- |
| button, form, screenshot | `public/feedback.js` (no build step) |
| screenshot library (loaded when used) | `public/vendor/modern-screenshot.js` |
| endpoint | `functions/api/feedback.js` |
| on site pages | `src/layouts/Base.astro`, `DRAFTS=1` builds |
| on games | `functions/apps/[[path]].js`, owner mode only; the game repos are untouched |
| on self-hosted apps | one line in each app's HTML (below) |

## How it works

1. The browser posts the note, page address, title and optional screenshot to
   `/api/feedback` on drafts.lloyd.studio, which checks the Cloudflare Access login.
2. The endpoint calls the scheduled task **Drafts feedback box** with the note.
   The task has no schedule; its saved prompt says how to handle a note, and
   each call opens a new thread. Limit: 30 notes an hour.
3. The token stays on the server, in `FEEDBACK_TOKEN`.

**Screenshots** are redrawn from the page itself, because phones have no screen
capture for websites. The preview shows what will be sent. Images from other
sites and embedded frames can come out blank. They are kept in the private D1
database and deleted after 7 days. Claude opens one through a link with a long
random key on lloyd.studio: no login, so treat the link as private. This repo is
public: never commit a note, a screenshot or its link.

## Setup

1. Edit the *Drafts feedback box* task at
   [claude.ai/code/routines](https://claude.ai/code/routines) → **+** by Trigger →
   **API** → **Generate token**.
2. Cloudflare → Workers & Pages → the **owner** project → Settings → Variables
   and Secrets (Production) → add `FEEDBACK_TOKEN`, type *Secret*.
3. Deployments → latest → ⋯ → Retry deployment.
4. For screenshots, the project's cloud environment must allow `lloyd.studio`.

If a token leaks, **Regenerate** it in the task and repeat steps 2 and 3. If the
task is ever recreated, update `FIRE_URL` in `functions/api/feedback.js`.

## Adding it to a self-hosted app

In `<head>` (`async`, so the app still loads if the site is unreachable):

```html
<script async src="https://lloyd.studio/feedback.js"></script>
```

It does nothing unless the page is on a `*.lloyd.studio` host, so it is safe in
a public repo. The app must be listed in `src/data/apps.js` with its
`https://<name>.lloyd.studio` address: the endpoint accepts notes only from those.
