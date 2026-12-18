'use strict';

const DAILY_COUNT = 5;
const STORAGE_KEY = 'ghosty.reading.v1';
const RETRY_MS = 60_000;
const byId = (id) => document.getElementById(id);
const dateFormat = new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric' });
const bookmark = '<svg viewBox="0 0 24 24" aria-hidden="true"><path stroke-linejoin="round" d="M6 4h12v16l-6-4-6 4z"/></svg>';
const palettes = [
  ['#e5bb73', '#32291c', '#efe4d4'],
  ['#5d507e', '#fff9eb', '#ebe4f1'],
  ['#a95348', '#fff8eb', '#f5e5e0'],
  ['#a6c0ac', '#182e22', '#e5eee8'],
  ['#2f565a', '#fff9ec', '#ddebec'],
];

let state = loadState();
let editionDate;
let editionBooks = [];
let expiresAt = 0;
let timer;
let pending;
const reader = createReader();

function loadState() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
    const saved = new Map();
    for (const item of Array.isArray(stored?.saved) ? stored.saved : []) {
      const book = typeof item === 'string' && Object.hasOwn(legacyBooks, item) ? legacyBooks[item] : item;
      if (typeof book?.id === 'string' && typeof book.title === 'string' && typeof book.author === 'string') {
        saved.set(book.id, book);
      }
    }
    return { saved, read: new Set(Array.isArray(stored?.read) ? stored.read : []) };
  } catch {
    return { saved: new Map(), read: new Set() };
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ saved: [...state.saved.values()], read: [...state.read] }));
  } catch {
    announce('Browser storage is unavailable. Changes will last for this session.');
  }
}

function announce(message) {
  byId('status').textContent = message;
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function readingTime(book) {
  return Number.isFinite(book.wordCount) ? `${Math.ceil(book.wordCount / 200)} min read` : '';
}

function bookMeta(book) {
  return [readingTime(book), book.chapters?.length ? `${book.chapters.length} chapters` : ''].filter(Boolean).join(' · ');
}

function coverMarkup(book) {
  const [color, ink] = palettes[book.title.length % palettes.length];
  const longest = Math.max(1, ...book.title.split(/\s+/).map((word) => word.length));
  const size = Math.min(20, 129 / longest, book.title.length > 24 ? 15 : 20);
  const image = Number.isSafeInteger(book.coverId) && book.coverId > 0
    ? `<img class="cover-image" src="https://covers.openlibrary.org/b/id/${book.coverId}-M.jpg?default=false" alt="" decoding="async">`
    : '';
  return `<span class="cover" style="--cover:${color};--cover-ink:${ink};--cover-title-size:${size}cqi" aria-hidden="true">
    <span class="cover-title">${escapeHTML(book.title)}</span>
    <span class="cover-author">${escapeHTML(book.author)}</span>${image}
  </span>`;
}

function saveMarkup(book) {
  return `<button class="icon-button" type="button" data-save="${escapeHTML(book.id)}" aria-pressed="${state.saved.has(book.id)}" aria-label="Bookmark ${escapeHTML(book.title)}">${bookmark}</button>`;
}

function featureMarkup(book) {
  return `<article class="feature">
    <div class="feature-copy">
      <p class="feature-label">Featured pick · ${bookMeta(book)}</p>
      <h2 class="feature-title">${escapeHTML(book.title)}</h2>
      <p class="feature-author">${escapeHTML(book.author)}</p>
      <div class="actions">
        <button class="primary-action" type="button" data-open="${escapeHTML(book.id)}">Start reading <span aria-hidden="true">→</span></button>
        ${saveMarkup(book)}
      </div>
    </div>
    <div class="feature-art">${coverMarkup(book)}</div>
  </article>`;
}

function cardMarkup(book) {
  const [, , tint] = palettes[book.title.length % palettes.length];
  const title = escapeHTML(book.title);
  const id = escapeHTML(book.id);
  return `<article class="book-card">
    <button class="card-art" type="button" data-open="${id}" aria-label="Open ${title}" style="--tint:${tint}">
      ${coverMarkup(book)}
    </button>
    <div class="card-details">
      <div><h3><button class="book-title" type="button" data-open="${id}" tabindex="-1">${title}</button></h3>
      <p class="book-author">${escapeHTML(book.author)}</p><p class="book-meta">${bookMeta(book)}</p></div>
      ${saveMarkup(book)}
    </div>
  </article>`;
}

function renderProgress() {
  const count = editionBooks.filter((book) => state.read.has(book.id)).length;
  byId('progress-label').textContent = `${count} of ${DAILY_COUNT} read`;
  byId('progress-label').closest('.progress').hidden = !editionBooks.length;
  byId('progress-markers').innerHTML = editionBooks.map((_, index) => (
    `<span${index < count ? ' class="is-read"' : ''}></span>`
  )).join('');
}

function showEdition(date, books, message) {
  const previousFocus = document.activeElement;
  const refocus = byId('today').contains(previousFocus) && previousFocus.matches('[data-open], [data-save]');
  editionDate = date;
  editionBooks = books;
  if (date) {
    byId('edition-date').dateTime = date;
    byId('edition-date').textContent = dateFormat.format(new Date(`${date}T12:00:00`));
  }
  byId('edition-status').hidden = !message;
  byId('edition-status').textContent = message;
  byId('featured').innerHTML = books.length ? featureMarkup(books[0]) : '';
  byId('more-title').parentElement.hidden = !books.length;
  byId('daily-books').innerHTML = books.slice(1).map(cardMarkup).join('');
  renderProgress();
  if (refocus) (byId('featured').querySelector('[data-open]') ?? byId('today-title')).focus();
}

async function loadEdition() {
  let delay = RETRY_MS;
  try {
    const response = await fetch('api/today.json', { cache: 'no-store', signal: AbortSignal.timeout(50_000) });
    if (!response.ok && response.status !== 503) throw new Error('Edition unavailable');
    const { date, books, nextRefreshAt } = await response.json();
    expiresAt = Date.parse(nextRefreshAt);
    if (response.ok && books.length === DAILY_COUNT && expiresAt > Date.now()) {
      if (date !== editionDate || !editionBooks.length) showEdition(date, books, '');
      delay = expiresAt - Date.now() + 50;
    } else {
      showEdition(date, [], 'Today’s readings are still being fetched. Ghosty will try again shortly.');
    }
  } catch {
    if (!editionBooks.length) showEdition(editionDate, [], 'Ghosty could not reach the daily edition. It will try again shortly.');
    else delay = Math.min(delay, Math.max(50, expiresAt - Date.now()));
  } finally {
    timer = setTimeout(refreshEdition, delay);
  }
}

function refreshEdition() {
  if (pending) return;
  clearTimeout(timer);
  if (location.protocol === 'file:') {
    byId('edition-status').innerHTML = 'Open <a href="http://127.0.0.1:4173">Ghosty on localhost</a> to load today’s readings.';
    return;
  }
  if (editionBooks.length && expiresAt <= Date.now()) showEdition(editionDate, [], 'Finding today’s books…');
  pending = loadEdition().finally(() => { pending = undefined; });
}

function renderSaved() {
  const books = [...state.saved.values()].reverse();
  byId('saved-count').textContent = books.length;
  byId('saved-count').hidden = !books.length;
  byId('saved-empty').hidden = Boolean(books.length);
  byId('saved-books').innerHTML = books.map(cardMarkup).join('');
  for (const button of document.querySelectorAll('[data-save]')) {
    button.setAttribute('aria-pressed', state.saved.has(button.dataset.save));
  }
}

function renderPage() {
  const page = location.hash === '#saved' ? 'saved' : 'today';
  byId('today').hidden = page !== 'today';
  byId('saved').hidden = page !== 'saved';
  for (const link of document.querySelectorAll('[data-page]')) {
    if (link.dataset.page === page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

function toggleBookmark(book, trigger) {
  const wasInSaved = byId('saved-books').contains(trigger);
  const removed = state.saved.delete(book.id);
  if (!removed) state.saved.set(book.id, book);
  announce(removed ? `Removed ${book.title} from saved books.` : `Saved ${book.title}.`);
  saveState();
  renderSaved();
  if (wasInSaved) (byId('saved-books').querySelector('[data-save]') ?? byId('saved-empty').querySelector('a')).focus();
}

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-open], [data-save]');
  if (!button) return;
  const id = button.dataset.open ?? button.dataset.save;
  const book = editionBooks.find((item) => item.id === id) ?? state.saved.get(id)
    ?? (reader.book?.id === id ? reader.book : null);
  if (!book) return;
  if (button.dataset.open) reader.open(book, button);
  else toggleBookmark(book, button);
});

document.addEventListener('error', (event) => {
  if (event.target.matches?.('.cover-image')) event.target.remove();
}, true);

window.addEventListener('hashchange', renderPage);
window.addEventListener('focus', refreshEdition);
window.addEventListener('pageshow', refreshEdition);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshEdition(); });
window.addEventListener('storage', (event) => {
  if (event.key !== STORAGE_KEY && event.key !== null) return;
  state = loadState();
  renderSaved();
  renderProgress();
  reader.updateCompletion();
});

renderSaved();
renderPage();
refreshEdition();
