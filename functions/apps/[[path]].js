// Serves the games under /apps/<slug>/... from their GitHub Pages sites, so
// they live at lloyd.studio/apps/ (and drafts.lloyd.studio/apps/) instead of a
// separate subdomain. The list of slugs is src/data/apps.js.
//
// Anything that isn't a game slug (/apps, /apps/pomodoro, ...) falls through to
// the static site. Games marked `drafts: true` 404 on the public site.
//
// In owner mode, pages opened in a tab also get the feedback box
// (public/feedback.js, docs/FEEDBACK.md). Everything else passes unchanged.

import { REPOS, GAME_ORIGIN, publicSlugs } from '../../src/data/apps.js';

const PUBLIC_SLUGS = publicSlugs();
const ORIGIN_HOSTS = new Set([new URL(GAME_ORIGIN).host, 'play.lloyd.studio']);

// Response headers worth passing through from GitHub Pages.
const KEEP = ['content-type', 'cache-control', 'etag', 'last-modified', 'expires', 'content-language'];

function ownerMode(url, env) {
  return env.DRAFTS === '1' || url.hostname.startsWith('drafts.') || url.hostname.includes('lloydio-owner');
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const [, , slug, ...rest] = url.pathname.split('/'); // "", "apps", slug, ...
  const repo = slug && REPOS[slug];
  if (!repo) return context.next();

  if (!ownerMode(url, env) && !PUBLIC_SLUGS.has(slug)) {
    return new Response('Not found', { status: 404 });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }

  // /apps/<slug> → /apps/<slug>/ so the game's relative paths resolve.
  if (rest.length === 0) {
    return Response.redirect(`${url.origin}/apps/${slug}/${url.search}`, 301);
  }

  // Only whole pages: not frames, nor HTML a game fetches for itself.
  const addBox = ownerMode(url, env) && request.method === 'GET' && request.headers.get('sec-fetch-dest') === 'document';

  const upstream = `${GAME_ORIGIN}/${repo}/${rest.join('/')}${url.search}`;
  const fwd = new Headers();
  const pass = ['accept', 'accept-language'];
  // A "not modified" or partial answer would leave nothing to add the box to.
  if (!addBox) pass.push('if-none-match', 'if-modified-since', 'range');
  for (const h of pass) {
    const v = request.headers.get(h);
    if (v) fwd.set(h, v);
  }
  // Follow redirects that only change the host (github.io → a custom domain)
  // here; pass any that change the path on to the browser.
  let target = upstream;
  let res;
  for (let hop = 0; hop < 3; hop++) {
    res = await fetch(target, {
      method: request.method,
      headers: fwd,
      redirect: 'manual',
      cf: { cacheEverything: true, cacheTtl: 300 },
    });
    const next = res.headers.get('location');
    if (!next) break;
    const to = new URL(next, target);
    const from = new URL(target);
    if (to.host === from.host || to.pathname !== from.pathname || to.search !== from.search) break;
    target = to.href;
  }

  const headers = new Headers();
  for (const h of KEEP) {
    const v = res.headers.get(h);
    if (v) headers.set(h, v);
  }

  // GitHub Pages redirects folders to their trailing-slash form. Point those
  // redirects back at /apps/<slug>/ instead of at github.io.
  const loc = res.headers.get('location');
  if (loc) {
    const to = new URL(loc, target);
    const prefix = `/${repo}/`;
    if (ORIGIN_HOSTS.has(to.host) && (to.pathname + '/').startsWith(prefix)) {
      headers.set('location', `/apps/${slug}/${to.pathname.slice(prefix.length)}${to.search}`);
    } else {
      headers.set('location', to.href);
    }
  }

  const boxed = addBox && res.ok && /^text\/html\b/i.test(headers.get('content-type') || '');
  if (!boxed) return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  headers.delete('etag'); // they describe the page without the box
  headers.delete('last-modified');
  return withFeedbackBox(new Response(res.body, { status: res.status, statusText: res.statusText, headers }));
}

// First in <head>, so the box can keep its keystrokes from the game's own
// listeners. Pages with no <head> tag get it at the end.
function withFeedbackBox(res) {
  const tag = '<script src="/feedback.js"></script>';
  let added = false;
  return new HTMLRewriter()
    .on('head', {
      element(el) {
        if (added) return;
        el.prepend(tag, { html: true });
        added = true;
      },
    })
    .onDocument({
      end(end) {
        if (!added) end.append(tag, { html: true });
      },
    })
    .transform(res);
}
