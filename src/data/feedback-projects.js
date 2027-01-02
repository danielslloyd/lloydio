// Which Claude project a feedback note goes to. Read by functions/api/feedback.js;
// how to connect a project is in docs/FEEDBACK.md.
//
//   main site (anything but /apps)     → lloydio
//   an app listed in APP_PROJECTS      → its own project
//   every other app, and /apps itself  → apps
//
// Until a project has a `task` and its token is in Cloudflare, its notes go to
// lloydio instead, marked with the project they were meant for.

// name   the project's name on Claude
// task   id of its feedback scheduled task (trig_...; not a secret)
// token  the Cloudflare Secret that holds that task's API token
export const PROJECTS = {
  lloydio: { name: 'Lloydio', task: 'trig_01KeWPckPeJgFgPDdFauJyyV', token: 'FEEDBACK_TOKEN' },
  apps: { name: 'Lloydio Apps', task: 'trig_0185XP3s4AmPY9f9NFvVkSPj', token: 'FEEDBACK_TOKEN_APPS' },
  canyon: { name: 'Canyon', task: 'trig_01Q2aiKuse73G2Bne8PDshaQ', token: 'FEEDBACK_TOKEN_CANYON' },
};

// Apps with a project of their own: app → key in PROJECTS. An app is its path
// under /apps/ ('wormhole', or 'sandbox/Vocab' for one page of a shared repo;
// the longest match wins) or, if self-hosted, its host ('azimuth.lloyd.studio').
export const APP_PROJECTS = {
  canyon: 'canyon',
};

/** The key in PROJECTS for a note sent from this address. */
export function projectFor(page, appProjects = APP_PROJECTS) {
  let url;
  try {
    url = new URL(page);
  } catch {
    return 'lloydio';
  }
  const own = (app) => (Object.hasOwn(appProjects, app) ? appProjects[app] : '');
  // drafts.lloyd.studio is the site; the other subdomains are self-hosted apps.
  if (/^(?!drafts\.)[\w-]+\.lloyd\.studio$/.test(url.hostname)) return own(url.hostname) || 'apps';

  const [top, ...path] = url.pathname.split('/').filter(Boolean);
  if (top !== 'apps') return 'lloydio';
  for (let n = path.length; n > 0; n--) {
    const key = own(path.slice(0, n).join('/'));
    if (key) return key;
  }
  return 'apps';
}
