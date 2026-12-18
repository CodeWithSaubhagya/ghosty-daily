# Ghosty

Ghosty publishes five nonfiction readings each day. A GitHub Actions workflow looks up books with Open Library, selects sufficiently long sections from Wikipedia, and publishes the edition to GitHub Pages. Each reading links to its source and license.

The workflow starts at midnight IST (18:30 UTC) with a retry at 12:20 AM IST. GitHub can queue or delay scheduled runs. The `editions` branch carries the most recent list so the next edition can skip those books. Saved books, reading positions, and reader settings are stored in the browser.

## Run locally

Use Node.js 24 and run `node server.mjs`, then open `http://127.0.0.1:4173`.
