import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { BOOK_COUNT, MIN_WORDS, editionClock, findDailyBooks, withBookInsights } from '../edition.mjs';

const [stateFile, publicFile] = process.argv.slice(2);
if (!stateFile || !publicFile) throw new Error('Usage: node scripts/build-edition.mjs STATE_FILE PUBLIC_FILE');

const now = new Date();
const { date, nextRefreshAt } = editionClock(now);
const previous = JSON.parse(await readFile(stateFile, 'utf8'));

if (!Array.isArray(previous.books)) throw new Error('Stored edition does not contain a book list');

const books = previous.date === date
  && previous.books.length === BOOK_COUNT
  && previous.books.every((book) => book.wordCount >= MIN_WORDS && book.chapters?.length >= 2)
  ? previous.books
  : await findDailyBooks({ now, previousBooks: previous.books });

if (editionClock().date !== date) throw new Error('Midnight passed before the edition could be published');

await mkdir(dirname(publicFile), { recursive: true });
await writeFile(publicFile, JSON.stringify({ date, books: books.map(withBookInsights), nextRefreshAt }) + '\n');
if (books !== previous.books) await writeFile(stateFile, JSON.stringify({ date, books }) + '\n');
console.log(`Prepared the ${date} IST edition with ${books.length} sourced readings.`);
