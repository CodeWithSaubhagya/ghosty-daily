import bookInsights from './public/js/book-insights.json' with { type: 'json' };

export const BOOK_COUNT = 5;
export const MIN_WORDS = 400;
const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 330 * 60_000;
const SOURCE = 'Ghosty/1.0 (https://github.com/CodeWithSaubhagya/ghosty-daily)';

const nonfiction = [
  ['The Intelligent Investor', 'Benjamin Graham'],
  ['Thinking, Fast and Slow', 'Daniel Kahneman'],
  ['The Design of Everyday Things', 'Don Norman'],
  ['The Tipping Point', 'Malcolm Gladwell'],
  ['Outliers', 'Malcolm Gladwell', 'Outliers (book)'],
  ['The Power of Habit', 'Charles Duhigg'],
  ['The 7 Habits of Highly Effective People', 'Stephen R. Covey'],
  ["The Innovator's Dilemma", 'Clayton M. Christensen'],
  ['The Black Swan', 'Nassim Nicholas Taleb', 'The Black Swan: The Impact of the Highly Improbable'],
  ['The Signal and the Noise', 'Nate Silver'],
  ['The Shallows', 'Nicholas Carr'],
  ['Silent Spring', 'Rachel Carson'],
  ['The Structure of Scientific Revolutions', 'Thomas S. Kuhn'],
  ['The Selfish Gene', 'Richard Dawkins'],
  ['A Brief History of Time', 'Stephen Hawking'],
  ['Cosmos', 'Carl Sagan', 'Cosmos (Sagan book)'],
  ['The Demon-Haunted World', 'Carl Sagan'],
  ['Guns, Germs, and Steel', 'Jared Diamond'],
  ['Sapiens: A Brief History of Humankind', 'Yuval Noah Harari'],
  ['The Emperor of All Maladies', 'Siddhartha Mukherjee'],
  ['The Immortal Life of Henrietta Lacks', 'Rebecca Skloot'],
  ['The Gene: An Intimate History', 'Siddhartha Mukherjee'],
  ['The Man Who Mistook His Wife for a Hat', 'Oliver Sacks'],
  ['The Mismeasure of Man', 'Stephen Jay Gould'],
  ['Gödel, Escher, Bach', 'Douglas Hofstadter'],
  ['Amusing Ourselves to Death', 'Neil Postman'],
  ['Understanding Media', 'Marshall McLuhan'],
  ['The Death and Life of Great American Cities', 'Jane Jacobs'],
  ['The Wealth of Nations', 'Adam Smith'],
  ['Walden', 'Henry David Thoreau'],
  ['The Right Stuff', 'Tom Wolfe', 'The Right Stuff (book)'],
  ['The Double Helix', 'James D. Watson'],
  ["Man's Search for Meaning", 'Viktor Frankl'],
];

const SKIP_HEADING = /^(?:about the author|author biography|biographical notes|reception|criticism|reviews?|awards?|editions|publications?|translations?|references|see also|external links|further reading|notes|sources|bibliography|adaptations?|sales|legacy|film|book contents|table of contents|marketing)/i;
const SEARCH_FIELDS = 'key,title,author_name,cover_i,first_publish_year';

export function withBookInsights(book) {
  return Object.hasOwn(bookInsights, book.title)
    ? { ...book, insights: bookInsights[book.title] }
    : book;
}

export function editionClock(now = new Date()) {
  const day = Math.floor((Number(now) + IST_OFFSET_MS) / DAY_MS);
  return {
    day,
    date: new Date(day * DAY_MS).toISOString().slice(0, 10),
    nextRefreshAt: new Date((day + 1) * DAY_MS - IST_OFFSET_MS).toISOString(),
  };
}

function wordCount(text) {
  return text.match(/\S+/g)?.length ?? 0;
}

export function parseChapters(extract) {
  const chapters = [];
  let title = 'Overview';
  let skippedLevel = 0;
  let chapter = null;
  for (const rawLine of extract.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const heading = /^(={2,})\s*(.*?)\s*\1$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      if (skippedLevel && level <= skippedLevel) skippedLevel = 0;
      if (SKIP_HEADING.test(heading[2])) skippedLevel ||= level;
      title = heading[2];
      chapter = null;
    } else if (!skippedLevel && wordCount(line) >= 12) {
      if (!chapter) {
        chapter = { title, paragraphs: [] };
        chapters.push(chapter);
      }
      chapter.paragraphs.push(line);
    }
  }
  return chapters;
}

function normalize(text) {
  return text.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

async function fetchJSON(url, fetcher) {
  const response = await fetcher(url, {
    headers: { 'User-Agent': SOURCE, 'Api-User-Agent': SOURCE, Accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`${url.hostname} returned HTTP ${response.status}`);
  return response.json();
}

async function searchTrending(fetcher) {
  const url = new URL('https://openlibrary.org/search.json');
  url.search = new URLSearchParams({
    q: 'subject:nonfiction language:eng', sort: 'trending', limit: '35', fields: SEARCH_FIELDS,
  });
  const { docs } = await fetchJSON(url, fetcher);
  if (!Array.isArray(docs)) throw new Error('Open Library did not return book results');
  return docs.filter((book) => typeof book.title === 'string' && /^\/works\/OL\d+W$/.test(book.key)
    && Array.isArray(book.author_name) && typeof book.author_name[0] === 'string');
}

async function fetchReading(title, author, article, fetcher) {
  const url = new URL('https://en.wikipedia.org/w/api.php');
  url.search = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', titles: article, redirects: '1',
    prop: 'extracts', explaintext: '1', exsectionformat: 'wiki',
  });
  const page = (await fetchJSON(url, fetcher)).query?.pages?.[0];
  if (!page?.pageid || typeof page.extract !== 'string') return null;
  const lead = normalize(page.extract.slice(0, 1600));
  const surname = normalize(author).split(' ').at(-1);
  if (!surname || !lead.split(' ').includes(surname)
    || !/\b(book|essay|treatise|memoir|work|novel)\b/.test(lead)) return null;

  const chapters = parseChapters(page.extract);
  const wordTotal = chapters.reduce((sum, chapter) => (
    sum + chapter.paragraphs.reduce((total, paragraph) => total + wordCount(paragraph), 0)
  ), 0);
  if (chapters.length < 2 || wordTotal < MIN_WORDS) return null;
  return {
    chapters,
    wordCount: wordTotal,
    source: {
      title: page.title,
      url: `https://en.wikipedia.org/?curid=${page.pageid}`,
      author: 'Wikipedia contributors',
      license: 'CC BY-SA 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    },
  };
}

export async function findDailyBooks({ now = new Date(), previousBooks = [], fetcher = fetch } = {}) {
  const trending = await searchTrending(fetcher);
  const candidates = new Map();
  const trendingByTitle = new Map(trending.map((book) => [normalize(book.title), book]));
  const excluded = new Set(previousBooks.map((book) => normalize(book.title)));
  const offset = (editionClock(now).day * BOOK_COUNT) % nonfiction.length;
  const rotated = nonfiction.slice(offset).concat(nonfiction.slice(0, offset));

  for (const [title, author, article = title] of rotated) {
    const key = normalize(title);
    if (excluded.has(key)) continue;
    candidates.set(key, { title, author, article, metadata: trendingByTitle.get(key) });
  }

  // Prefer titles from the live search that have a known nonfiction reading source.
  const ranked = [...candidates.values()].sort((a, b) => Number(Boolean(b.metadata)) - Number(Boolean(a.metadata)));
  const picks = [];
  for (const [index, { title, author, article, metadata }] of ranked.entries()) {
    if (index && fetcher === fetch) await new Promise((resolve) => setTimeout(resolve, 500));
    const reading = await fetchReading(title, author, article, fetcher);
    if (!reading) continue;
    picks.push({
      id: `wiki-${new URL(reading.source.url).searchParams.get('curid')}`,
      title,
      author,
      coverId: Number.isSafeInteger(metadata?.cover_i) ? metadata.cover_i : null,
      year: Number.isSafeInteger(metadata?.first_publish_year) ? metadata.first_publish_year : null,
      ...reading,
    });
    if (picks.length === BOOK_COUNT) break;
  }
  if (picks.length !== BOOK_COUNT) throw new Error('Could not find five books with sufficiently long sourced readings');
  await fillBookCovers(picks, fetcher);
  return picks;
}

async function fillBookCovers(books, fetcher) {
  const missing = books.filter((book) => !book.coverId);
  if (!missing.length) return;
  const url = new URL('https://openlibrary.org/search.json');
  url.search = new URLSearchParams({
    q: missing.map((book) => `title:"${book.title}"`).join(' OR '),
    fields: SEARCH_FIELDS,
    limit: '40',
  });
  try {
    const { docs } = await fetchJSON(url, fetcher);
    if (!Array.isArray(docs)) return;
    for (const book of missing) {
      const match = docs.find((item) => typeof item.title === 'string'
        && normalize(item.title) === normalize(book.title)
        && Array.isArray(item.author_name) && item.author_name.some((author) => typeof author === 'string'
          && normalize(author).split(' ').at(-1) === normalize(book.author).split(' ').at(-1))
        && Number.isSafeInteger(item.cover_i) && item.cover_i > 0);
      if (match) book.coverId = match.cover_i;
    }
  } catch {
    // A missing cover leaves the text cover available.
  }
}
