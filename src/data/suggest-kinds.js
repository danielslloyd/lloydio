// What the suggestion box asks for on each page: the button and form title,
// the main field's label, and the kind saved with it (shown on /inbox).
// Read by SuggestBox.astro and functions/api/suggest.js. First match wins, so
// keep longer paths above shorter ones. Don't rename a `kind`: rows store it.
export const SUGGEST_KINDS = [
  { path: '/books/childrens', kind: 'childrens-book', title: "Suggest a children's book", label: 'book (link or title)' },
  { path: '/books', kind: 'book', title: 'Suggest a book', label: 'book (link or title)' },
  { path: '/feed', kind: 'episode', title: 'Suggest an episode', label: 'article or episode (link or title)' },
  { path: '/commonplace', kind: 'note', title: 'Suggest a note', label: 'note (text or link)' },
  { path: '/quotes', kind: 'quote', title: 'Suggest a quote', label: 'quote, and who said it' },
  { path: '/beautiful', kind: 'beautiful', title: 'Suggest something beautiful', label: 'link or description' },
  { path: '/infographics', kind: 'infographic', title: 'Suggest an infographic', label: 'infographic (link or description)' },
  { path: '/apps', kind: 'app', title: 'Suggest an app', label: 'app or idea' },
  { path: '/', kind: 'other', title: 'Suggest something', label: 'link or text' },
];

export const suggestFor = (pathname) => SUGGEST_KINDS.find((k) => pathname.startsWith(k.path));
