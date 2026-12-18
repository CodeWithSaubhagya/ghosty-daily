import { createServer } from 'node:http';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { BOOK_COUNT, MIN_WORDS, editionClock, findDailyBooks, withBookInsights } from './edition.mjs';

const RETRY_MS = 60_000;
const CLOCK_CHECK_MS = 60_000;

async function readCache(file) {
  try {
    const edition = JSON.parse(await readFile(file, 'utf8'));
    if (/^\d{4}-\d{2}-\d{2}$/.test(edition?.date) && Array.isArray(edition.books)
      && edition.books.length === BOOK_COUNT && edition.books.every((book) => (
        /^wiki-\d+$/.test(book?.id) && book.wordCount >= MIN_WORDS && Array.isArray(book.chapters)
      ))) return edition;
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Ghosty could not read the edition cache:', error.message);
  }
  return null;
}

export async function createEditionService({
  cacheFile, now = () => new Date(), search = findDailyBooks, retryMs = RETRY_MS,
}) {
  let edition = await readCache(cacheFile);
  let pending;
  let retryAt = 0;
  let retryDate;
  let timer;
  let running = false;

  async function refresh(date) {
    try {
      const books = await search({ now: now(), previousBooks: edition?.books ?? [] });
      if (editionClock(now()).date !== date) return;
      const nextEdition = { date, books };
      await mkdir(dirname(cacheFile), { recursive: true });
      await writeFile(`${cacheFile}.tmp`, JSON.stringify(nextEdition), 'utf8');
      await rename(`${cacheFile}.tmp`, cacheFile);
      edition = nextEdition;
      console.log(`Ghosty published five books for ${date}.`);
    } catch (error) {
      retryDate = date;
      retryAt = Number(now()) + retryMs;
      console.error('Ghosty could not fetch today’s books:', error.message);
    }
  }

  async function today() {
    const { date } = editionClock(now());
    if (edition?.date !== date && (retryDate !== date || Number(now()) >= retryAt)) {
      pending ??= refresh(date).finally(() => { pending = undefined; });
      await pending;
    }
    const current = editionClock(now());
    return {
      date: current.date,
      books: edition?.date === current.date ? edition.books.map(withBookInsights) : [],
      nextRefreshAt: current.nextRefreshAt,
    };
  }

  async function run() {
    const current = await today();
    if (!running) return;
    const midnight = Date.parse(current.nextRefreshAt);
    const next = !current.books.length && retryDate === current.date ? Math.min(midnight, retryAt) : midnight;
    const needsFirstAttempt = !current.books.length && retryDate !== current.date;
    // Recheck after sleep or a clock adjustment without making extra upstream requests.
    const delay = needsFirstAttempt ? 10 : Math.max(10, next - Number(now()));
    timer = setTimeout(run, Math.min(delay, CLOCK_CHECK_MS));
  }

  return {
    today,
    start() {
      if (running) return;
      running = true;
      void run();
    },
    stop() {
      running = false;
      clearTimeout(timer);
    },
  };
}

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/index.html', ['index.html', 'text/html']],
  ['/css/styles.css', ['css/styles.css', 'text/css']],
  ['/icons/ghosty.svg', ['icons/ghosty.svg', 'image/svg+xml']],
  ['/js/app.js', ['js/app.js', 'text/javascript']],
  ['/js/books.js', ['js/books.js', 'text/javascript']],
  ['/js/book-insights.json', ['js/book-insights.json', 'application/json']],
  ['/js/reader.js', ['js/reader.js', 'text/javascript']],
]);

export async function startServer({ port = 4173, cacheFile } = {}) {
  const edition = await createEditionService({
    cacheFile: cacheFile ?? fileURLToPath(new URL('./.ghosty/reading-edition.json', import.meta.url)),
  });
  const server = createServer(async (request, response) => {
    const path = request.url?.split('?')[0];
    if (request.method !== 'GET') {
      response.writeHead(405, { Allow: 'GET' }).end();
      return;
    }
    if (path === '/api/today.json' || path === '/api/today') {
      const data = await edition.today();
      response.writeHead(data.books.length ? 200 : 503, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      }).end(JSON.stringify(data));
      return;
    }

    const asset = assets.get(path);
    if (!asset) {
      response.writeHead(404).end('Not found');
      return;
    }
    try {
      const contents = await readFile(new URL(`./public/${asset[0]}`, import.meta.url));
      response.writeHead(200, { 'Content-Type': `${asset[1]}; charset=utf-8` }).end(contents);
    } catch {
      response.writeHead(500).end('Could not load the page');
    }
  });

  server.once('close', () => edition.stop());
  server.listen(port, '127.0.0.1', () => {
    edition.start();
    console.log(`Ghosty is running at http://127.0.0.1:${server.address().port}`);
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await startServer({ port: Number(process.env.PORT ?? 4173) });
}
