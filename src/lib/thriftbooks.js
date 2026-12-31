// A ThriftBooks search, for books whose page there isn't known. An ISBN search
// goes straight to the book, so use the one in the Amazon link when there is one.
// Also used by functions/_bookmeta.js.
export function thriftbooksSearch({ title, author = '', amazon = '' }) {
  const isbn = amazon.match(/\/dp\/(\d{9}[\dX])\b/)?.[1];
  const words = [title.replace(/:.*$/, ''), author.split(',')[0]].filter(Boolean).join(' ');
  return `https://www.thriftbooks.com/browse/?b.search=${encodeURIComponent(isbn ?? words)}`;
}
