# Lexicon — your dictionary, written in stars

## [Click Here to visit the site](https://sjkaran.github.io/lexicon/)

A personal dictionary that runs entirely in the browser — no server, no build step, works offline.
Search any word; every word you learn becomes a star in your own constellation.

## Features
- Online lookup through three dictionary services with automatic fallback
- Saved words live in your browser (IndexedDB) — instant, offline, private
- Autocomplete over your library, keyboard-first (`/` to search, arrows, Enter, Esc)
- Coin your own words, edit, delete with **Undo**
- Constellation panel: filter, sort, type chips · Surprise me
- Export JSON / CSV, import JSON (merges, never overwrites)
- Installable PWA, loads offline after the first visit
- Responsive, accessible, respects reduced-motion

## Run locally
```
python -m http.server 8000      # then open http://localhost:8000
npm test                        # unit tests for the service layer (Node 18+, no dependencies)
```
(Opening `index.html` by double-click will not work: browsers block ES modules on `file://`.)

## Deploy on GitHub Pages
Push everything in this folder to the **root** of a repo → Settings → Pages → *Deploy from a branch* → `main` / root.

## Learn how it is built
Read **[ARCHITECTURE.md](ARCHITECTURE.md)**.

## Data note
Your words are stored per browser. Use **Export JSON** from the side panel as a backup. The 119 starter words in `data/words-seed.js` are loaded once on first visit; edit that file to change them (or regenerate it with `tools/export_seed.py`).
