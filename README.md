# A Stranger's Diary — GitHub Pages preview

**Live preview:** https://paramweb3.github.io/strangers-diary-preview/

A tactile 3D ring-bound diary on a late-night wooden desk. Strangers leave a true page; other strangers open the book and find a page they have not read yet. No names, no faces — just pages.

![A Stranger's Diary home](screenshots/home_shelf.png)

## What is in this preview

- The real Three.js binder from the project: leather cover, chrome rings, curved paper with drag/click/keyboard/swipe page turns, lighting, camera, shelf, flying book and magic pen.
- **HOME** — dim shelf behind an empty table with **WRITE** and **READ**.
- **READ** — picks a page from nine seed stories, paginates long stories, supports flat large-text mode on phones, report flow, and the “nothing left” / reread path.
- **WRITE** — clean diary flies out, opens, and the magic pen writes your text with drying ink and a soft scratch. Pages stay in this browser's `localStorage`.
- Refresh while reading resumes the same story on the same page.

> This is a **static GitHub Pages preview**. The full project runs a zero-dependency Node server and a shared SQLite book (approval desk, cross-visitor reads, fair server-side shuffling, real reports). On Pages, `/api/*` is answered by `preview-api.js` using browser storage, so stories written here are **local demo data** and are not shared between visitors.

## Screenshots

![The book flying clear of the shelf](screenshots/flight_clear_of_shelf.png)
![The magic pen writing with glowing ink](screenshots/pen_glow_typing.png)
![Reading a story on the ring-bound page](screenshots/read_open.png)

## Run locally

No build step, no npm:

```bash
python3 -m http.server 8080
# open http://127.0.0.1:8080/
```

Or open `index.html` through any static file server.

## Files

- `index.html` — the binder page, with relative asset paths for a project Pages subpath.
- `binder.css`, `binder.js` — the UI, 3D binder and interaction code.
- `preview-data.js` — the nine sample pages.
- `preview-api.js` — tiny in-browser stand-in for the Node/SQLite API (localStorage only).
- `fonts/`, `vendor/three.min.js`, `favicon.svg` — self-hosted assets.
- `screenshots/` — captures used in this README.

No external image assets, no trackers, no visitor identifiers are exposed. The real site uses an anonymous HttpOnly visitor cookie and a server-side read table.
