// Owner mode on /books/childrens: the ✎ on a row sets to read / read / a
// rating, and which editions are owned, through /api/childrens-books. Books
// stay in their group. (My Books has its own editor, in books.astro.)
const TOKEN_KEY = 'lloydio_owner_token';

function post(payload, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  return fetch('/api/childrens-books', { method: 'POST', headers, body: JSON.stringify(payload), credentials: 'include' });
}

async function send(payload) {
  // The Cloudflare Access cookie signs the request; the token is a fallback.
  let res = await post(payload, localStorage.getItem(TOKEN_KEY));
  if (res.status === 401) {
    localStorage.removeItem(TOKEN_KEY);
    const token = (prompt('Not authenticated. Owner token (CAPTURE_TOKEN):') || '').trim();
    if (!token) throw new Error('unauthorized');
    res = await post(payload, token);
    if (res.status === 401) throw new Error('unauthorized, token rejected');
    localStorage.setItem(TOKEN_KEY, token);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || `request failed (${res.status})`);
}

// Each save is a commit, so they go one at a time.
let queue = Promise.resolve();
function save(payload) {
  const run = queue.then(() => send(payload));
  queue = run.catch(() => {});
  return run;
}

function showState(row, status, rating) {
  const label = row.querySelector('.state-label');
  const span = label.firstElementChild; // keeps BookRow's scoped-style attribute
  const read = status === 'finished';
  span.className = !read ? 'status' : rating ? 'stars' : 'stars empty';
  span.title = !read ? '' : rating ? `${rating}/5` : 'unrated';
  span.textContent = !read ? status : '★'.repeat(rating ?? 0) + '☆'.repeat(5 - (rating ?? 0));
}

function showOwned(row, owned) {
  for (const o of row.querySelectorAll('option[data-owned]')) {
    const edition = o.value.slice(4);
    const on = owned.includes(edition);
    o.dataset.owned = String(on);
    o.textContent = `${on ? '☑' : '☐'} own the ${edition}`;
    const icon = row.querySelector(edition === 'book' ? '.shop.amazon' : '.shop.audible');
    icon.classList.toggle('owned', on);
    icon.title = icon.title.replace(/ · (audio)?book owned$/, '') + (on ? ` · ${edition} owned` : '');
  }
}

for (const sel of document.querySelectorAll('.kid-section .row-state')) {
  const row = sel.closest('.book-row');
  const id = row.dataset.bookId;
  let current = sel.value;
  const close = () => {
    row.classList.remove('editing');
    sel.hidden = true;
  };

  row.querySelector('.state-edit').addEventListener('click', () => {
    row.classList.add('editing');
    sel.hidden = false;
    sel.focus();
  });
  sel.addEventListener('blur', close);
  sel.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    sel.value = current;
    close();
  });
  sel.addEventListener('change', async () => {
    const value = sel.value;
    row.classList.add('saving');
    try {
      if (value.startsWith('own:')) {
        const owned = Array.from(sel.querySelectorAll('option[data-owned]'))
          .filter((o) => (o.value === value) !== (o.dataset.owned === 'true'))
          .map((o) => o.value.slice(4));
        await save({ id, owned });
        showOwned(row, owned);
      } else {
        const [status, stars] = value.split(':');
        const rating = stars ? Number(stars) : null;
        await save({ id, status, rating });
        current = value;
        showState(row, status, rating);
      }
    } catch (e) {
      alert('save failed: ' + e.message);
    } finally {
      sel.value = current;
      row.classList.remove('saving');
      close();
    }
  });
}
