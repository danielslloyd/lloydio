// The public "suggest a book" form (src/components/SuggestBook.astro).
const $ = (id) => document.getElementById(id);
const dialog = $('suggest-dialog');
const form = $('suggest-form');
const status = $('suggest-status');
const send = form.querySelector('[type=submit]');

let siteKey = '';
let widget = null; // Turnstile widget id
let token = '';
let loading = null;

fetch('/api/suggest')
  .then((r) => (r.ok ? r.json() : null))
  .then((d) => {
    if (!d || !d.enabled) return;
    siteKey = d.siteKey;
    $('suggest-open').hidden = false;
  })
  .catch(() => {});

// Turnstile is third-party code, so it loads only once someone opens the form.
function loadTurnstile() {
  loading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.onload = resolve;
    s.onerror = () => {
      loading = null;
      s.remove();
      reject(new Error('blocked'));
    };
    document.head.append(s);
  });
  return loading;
}

async function showCheck() {
  try {
    await loadTurnstile();
    if (widget !== null) return;
    widget = window.turnstile.render('#suggest-check', {
      sitekey: siteKey,
      // The normal widget is 300px wide; small phones get the compact one.
      size: $('suggest-check').clientWidth < 300 ? 'compact' : 'normal',
      theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
      callback: (t) => (token = t),
      'expired-callback': () => (token = ''),
      'error-callback': () => {
        token = '';
        status.textContent = 'The spam check could not run. Try reloading the page.';
      },
    });
  } catch {
    status.textContent = 'The spam check could not load. An ad blocker may be stopping it.';
  }
}

$('suggest-open').addEventListener('click', () => {
  status.textContent = '';
  dialog.showModal();
  showCheck();
});
$('suggest-close').addEventListener('click', () => dialog.close());

form.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  if (!token) {
    status.textContent = 'Still running the spam check. Try again in a moment.';
    showCheck();
    return;
  }
  send.disabled = true;
  status.textContent = 'sending…';
  try {
    const f = new FormData(form);
    const res = await fetch('/api/suggest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...Object.fromEntries(f), token }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not send that. Please try later.');
    status.textContent = 'Sent. Thank you!';
    $('suggest-book').value = $('suggest-note').value = ''; // keep the name for another
  } catch (e) {
    status.textContent = e instanceof TypeError ? 'No connection. Please try again.' : e.message;
  } finally {
    // Each token works once.
    token = '';
    if (widget !== null) window.turnstile.reset(widget);
    send.disabled = false;
  }
});
