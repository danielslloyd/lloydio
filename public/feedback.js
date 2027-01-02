// The owner's feedback box: a button on every drafts.lloyd.studio page, on the
// games under /apps/ and on the self-hosted apps. Each note starts Claude on it,
// in the project for that page
// (functions/api/feedback.js). Setup and details: docs/FEEDBACK.md.
//
// Plain script, no build step, because it also runs inside pages this repo
// doesn't own. The form sits in a shadow root so neither side's CSS leaks.
(() => {
  const script = document.currentScript;
  const { hostname } = location;
  // This site's own dev server, not a self-hosted app opened on the PC itself:
  // from there the login on drafts.lloyd.studio can't be used.
  const local = ['localhost', '127.0.0.1'].includes(hostname) && new URL(script.src).origin === location.origin;
  const owner = hostname === 'drafts.lloyd.studio' || local;
  // Never on the public site, on someone else's copy of an app, or in a frame.
  if (window.top !== window || window.__feedbackBox) return;
  if (!owner && (!hostname.endsWith('.lloyd.studio') || hostname === 'www.lloyd.studio')) return;
  window.__feedbackBox = true;

  const HOME = 'https://drafts.lloyd.studio';
  const ENDPOINT = `${owner ? '' : HOME}/api/feedback`;
  const LIBRARY = new URL('vendor/modern-screenshot.js', script.src).href;
  const MAX_IMAGE = 1_300_000; // characters of data URL; the server's limit is a little higher

  const host = document.createElement('div');
  host.id = 'lloydio-feedback';

  // Games listen for keys and touches on the window. While the box has them,
  // stop them there first, or typing "w" would also drive a tank.
  for (const type of ['keydown', 'keyup', 'keypress', 'beforeinput', 'input', 'paste', 'wheel',
    'pointerdown', 'pointermove', 'pointerup', 'mousedown', 'mousemove', 'mouseup',
    'touchstart', 'touchmove', 'touchend']) {
    window.addEventListener(type, (e) => {
      if (e.composedPath().includes(host)) e.stopImmediatePropagation();
    }, { capture: true, passive: true });
  }
  for (const type of ['click', 'dblclick', 'contextmenu']) host.addEventListener(type, (e) => e.stopPropagation());

  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; font-family: system-ui, sans-serif; }
      .open {
        position: fixed; z-index: 2147483000; right: 1rem; bottom: 1rem;
        font-size: 14px; color: #111; background: #fff; border: 1px solid #111;
        padding: 5px 11px; cursor: pointer; opacity: .85;
      }
      .open:hover, .open:focus-visible { opacity: 1; }
      /* Apps keep controls in the corners, so there it is a tab on the edge. */
      .open.edge {
        right: 0; bottom: auto; top: 50%; writing-mode: vertical-rl; font-size: 12px;
        padding: 9px 4px; border-right: 0; opacity: .55;
      }
      dialog {
        width: min(26rem, calc(100vw - 1rem)); max-height: calc(100dvh - 2rem); overflow-y: auto;
        color: #111; background: #fff; border: 1px solid #111; padding: 14px;
      }
      dialog::backdrop { background: rgba(0, 0, 0, .45); }
      h2 { margin: 0 0 10px; font-size: 18px; }
      /* 16px keeps iPhones from zooming in on focus. */
      textarea { width: 100%; font-size: 16px; padding: 8px; color: inherit; background: inherit; border: 1px solid #999; }
      label { display: flex; gap: 8px; align-items: center; margin-top: 10px; font-size: 15px; }
      input { width: 18px; height: 18px; margin: 0; }
      img { display: block; max-width: 100%; max-height: 35dvh; margin-top: 10px; border: 1px solid #999; }
      img[hidden] { display: none; }
      p { margin: 10px 0 0; font-size: 14px; overflow-wrap: anywhere; }
      p:empty { display: none; }
      a { color: inherit; }
      .row { display: flex; gap: 8px; margin-top: 12px; }
      .row button { font-size: 15px; padding: 6px 14px; color: #111; background: #fff; border: 1px solid #111; cursor: pointer; }
      .row button:disabled { opacity: .5; }
      .dark .open, .dark dialog, .dark .row button { color: #eee; background: #181818; border-color: #aaa; }
      @media print { .open { display: none; } }
    </style>
    <div class="wrap">
      <button type="button" class="open">feedback</button>
      <dialog aria-labelledby="title">
        <form>
          <h2 id="title">Feedback for Claude</h2>
          <textarea rows="5" maxlength="8000" required aria-label="Your note"></textarea>
          <label><input type="checkbox" /> attach a screenshot</label>
          <img alt="The screenshot that will be sent" hidden />
          <p role="status"></p>
          <div class="row"><button type="submit">send</button><button type="button" class="close">close</button></div>
        </form>
      </dialog>
    </div>`;
  const $ = (s) => root.querySelector(s);
  const [wrap, open, dialog, form, note, box, preview, status, send] =
    ['.wrap', '.open', 'dialog', 'form', 'textarea', 'input', 'img', 'p', '[type=submit]'].map($);
  // /apps/<slug>/... is a game; /apps and /apps/pomodoro are pages of the site.
  if (!owner || /^\/apps\/[^/]+\//.test(location.pathname)) open.classList.add('edge');

  let shot = '';
  let taking = null; // the capture under way, so "send" can wait for it

  const say = (text, link, label) => {
    status.textContent = text;
    if (!link) return;
    const a = document.createElement('a');
    a.href = link;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = label;
    status.append(' ', a);
  };
  const clearShot = () => {
    shot = '';
    box.checked = false;
    preview.hidden = true;
    preview.removeAttribute('src');
  };

  open.addEventListener('click', () => {
    const theme = document.documentElement.dataset.theme;
    wrap.classList.toggle('dark', theme ? theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
    say('');
    if (document.pointerLockElement) document.exitPointerLock();
    dialog.showModal();
    note.focus();
  });
  $('.close').addEventListener('click', () => dialog.close());
  // A picture of the page as it was last time would be misleading later.
  dialog.addEventListener('close', clearShot);

  box.addEventListener('change', () => {
    if (!box.checked) return clearShot();
    say('taking the screenshot…');
    const mine = (taking = capture().then(
      (url) => {
        if (taking !== mine || !box.checked) return;
        shot = url;
        preview.src = url;
        preview.hidden = false;
        say('');
      },
      (e) => {
        if (taking !== mine) return;
        clearShot();
        say(`Could not take a screenshot here (${e.message}). You can still send the note.`);
      }
    ).finally(() => { if (taking === mine) taking = null; }));
  });

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (send.disabled || !note.value.trim()) return;
    send.disabled = true;
    try {
      if (taking) {
        const wanted = box.checked;
        await taking;
        if (wanted && !shot) return; // say why, and let them decide
      }
      say('sending…');
      let res;
      try {
        // text/plain keeps this a "simple" request: Access would refuse the
        // preflight that a JSON post from a self-hosted app needs.
        res = await fetch(ENDPOINT, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'text/plain' },
          body: JSON.stringify({
            note: note.value.trim(),
            page: location.href,
            title: document.title,
            view: `${innerWidth}x${innerHeight}`,
            screenshot: shot || undefined,
          }),
        });
      } catch {
        say('Not sent: no connection, or you are signed out.', HOME, 'Sign in, then send again.');
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        say(`Not sent: ${data?.error || `the site answered ${res.status}. Reload to sign in again; copy your note first.`}`);
        return;
      }
      note.value = '';
      clearShot();
      say(`Sent${data.project ? ` to ${data.project}` : ''}. Claude is starting on it.`, data.url, 'Watch');
    } finally {
      send.disabled = false;
    }
  });

  // ---- Screenshot ---------------------------------------------------------
  // Redraws the visible part of the page from its DOM. Phones have no screen
  // capture for web pages, and this needs no prompt on desktop either.
  let library = null;
  function loadLibrary() {
    library ||= new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = LIBRARY;
      s.onload = () => resolve(window.modernScreenshot);
      s.onerror = () => {
        library = null;
        reject(new Error('the screenshot code did not load'));
      };
      document.head.append(s);
    });
    return library;
  }

  async function capture() {
    const { domToCanvas } = await loadLibrary();
    const width = document.documentElement.clientWidth || innerWidth;
    const height = innerHeight;
    const page = document.documentElement;
    const undo = [];
    let timer;
    try {
      undo.push(await freezeCanvases());
      undo.push(markPinned());
      const inView = (r) => r.bottom > -50 && r.top < height + 50 && r.right > -50 && r.left < width + 50;
      const css = getComputedStyle(page);
      const bodyBg = document.body ? getComputedStyle(document.body).backgroundColor : '';
      const clear = (c) => !c || c === 'transparent' || c === 'rgba(0, 0, 0, 0)';
      const canvas = await Promise.race([
        domToCanvas(page, {
          width,
          height,
          scale: Math.min(devicePixelRatio || 1, 2, 1600 / width),
          backgroundColor: !clear(css.backgroundColor) ? css.backgroundColor : !clear(bodyBg) ? bodyBg : '#fff',
          style: { transform: `translate(${-scrollX}px, ${-scrollY}px)`, transformOrigin: '0 0', overflow: 'visible' },
          timeout: 6000,
          // Skip what is inside off-screen elements. The elements themselves
          // stay, at their size, so the layout holds; long pages take seconds
          // instead of minutes.
          filter: (node) => {
            if (node === host) return false;
            const parent = node.parentElement;
            if (!parent || parent === page || parent === document.body || parent.closest('head, svg')) return true;
            if (inView(parent.getBoundingClientRect())) return true;
            return node.nodeType === 1 && inView(node.getBoundingClientRect());
          },
          onCloneEachNode: (el) => {
            const shift = el.dataset?.feedbackShift;
            if (shift) el.style.translate = shift;
          },
        }),
        new Promise((_, no) => { timer = setTimeout(() => no(new Error('it took too long')), 25000); }),
      ]);
      if (!canvas.width || !canvas.height) throw new Error('it came out empty');
      for (const quality of [0.85, 0.7, 0.5, 0.3]) {
        const url = canvas.toDataURL('image/jpeg', quality);
        if (url.length <= MAX_IMAGE) return url;
      }
      throw new Error('it is too big');
    } finally {
      clearTimeout(timer);
      undo.reverse().forEach((f) => f());
    }
  }

  // A WebGL canvas can only be read in the frame it was drawn in, so copy each
  // canvas right after the game's own frame and hand the copy to the library.
  function freezeCanvases() {
    const all = [...document.querySelectorAll('canvas')].filter((c) => c.width && c.height);
    if (!all.length) return () => {};
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(fallback);
        for (const c of all) {
          try {
            const url = c.toDataURL();
            c.toDataURL = () => url; // shadows the method on this element only
          } catch { /* drawn from another site's images: it stays blank */ }
        }
        resolve(() => all.forEach((c) => delete c.toDataURL));
      };
      // Hidden tabs get no frames.
      const fallback = setTimeout(done, 500);
      requestAnimationFrame(() => requestAnimationFrame(done));
    });
  }

  // The copy is laid out unscrolled and then shifted, which would carry fixed
  // and stuck elements away with it. Note how far each must move back.
  function markPinned() {
    const marked = [];
    if (scrollX || scrollY) {
      for (const el of document.body.querySelectorAll('*')) {
        if (el === host) continue;
        const { position } = getComputedStyle(el);
        let shift = '';
        if (position === 'fixed') shift = `${scrollX}px ${scrollY}px`;
        else if (position === 'sticky') {
          const now = el.getBoundingClientRect();
          const was = el.style.position;
          el.style.position = 'relative';
          const inset = getComputedStyle(el);
          const top = parseFloat(inset.top) || 0;
          const left = parseFloat(inset.left) || 0;
          const flat = el.getBoundingClientRect();
          el.style.position = was;
          shift = `${now.left - flat.left + left}px ${now.top - flat.top + top}px`;
        }
        if (shift) {
          el.dataset.feedbackShift = shift;
          marked.push(el);
        }
      }
    }
    return () => marked.forEach((el) => delete el.dataset.feedbackShift);
  }

  const mount = () => document.body.append(host);
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount);
})();
