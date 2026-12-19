# Lexicon — architecture guide

This document is for **studying the design**, not the syntax. Read it once, then read the code in the order given at the bottom.

---

## 1. The one-sentence version

> A **service** (`dictionary.js`) holds all the rules and talks to two replaceable **adapters** (storage and online providers); everything you see is a set of **views** that subscribe to the service's `change` event and call back into it through a thin **composition root** (`main.js`).

## 2. The layers

```
┌───────────────────────────────────────────────────────────────────────────┐
│  VIEW LAYER (DOM + canvas) — draws things, forwards clicks, owns no rules   │
│     sky.js        ui/search.js   ui/folio.js   ui/library.js   ui/editor.js │
│                   ui/toast.js                                               │
└──────────────▲───────────────────────────────────────────┬────────────────┘
      subscribes to "change"                          calls actions
               │                                           │
┌──────────────┴───────────────────────────────────────────▼────────────────┐
│  main.js — COMPOSITION ROOT: builds everything, wires it together,          │
│  defines "actions" (lookup, remove+undo, import/export, shortcuts…)         │
└──────────────▲───────────────────────────────────────────┬────────────────┘
               │ emits "change"                            │ method calls
┌──────────────┴───────────────────────────────────────────▼────────────────┐
│  SERVICE / DOMAIN — dictionary.js                                           │
│  validation · "library first, then internet" · add/edit/remove/undo ·       │
│  import/export · local search · in-memory index                             │
└──────────────┬───────────────────────────────────────────┬────────────────┘
        injected: store                            injected: lookupOnline
┌──────────────▼───────────────┐              ┌────────────▼────────────────┐
│ PERSISTENCE — store.js        │              │ NETWORK — providers.js       │
│ IndexedDB (or memory fallback)│              │ 3 dictionary APIs, fallback  │
└───────────────────────────────┘              └─────────────────────────────┘

 Cross-cutting, no dependencies upward:  config.js · util.js · events.js
```

**The dependency rule:** arrows only point *down*. The service never imports the DOM, `fetch`, or IndexedDB. The views never touch storage or the network. That single rule is what makes the app testable, replaceable and readable.

## 3. What each file is responsible for (and what it must *not* do)

| File | Responsibility | Must not |
|---|---|---|
| `config.js` | Constants: timeouts, limits, type colours | contain logic |
| `util.js` | Escape HTML, seeded random, download helper | know about words |
| `events.js` | 10-line publish/subscribe bus | know who listens |
| `store.js` | Save/load entries. Two interchangeable classes with the same six methods | validate words, know about UI |
| `providers.js` | Ask dictionary websites; normalise each reply to `{meaning, type}`; fall back to the next one | save anything, touch the DOM |
| **`dictionary.js`** | **The rules.** Validate, look up (library → web), add/edit/remove/restore, import/export, search | touch DOM / fetch / IndexedDB |
| `sky.js` | Draw stars on a canvas, hit-test hovers/clicks | change data |
| `ui/*.js` | Render one region each, report user intent upward | decide business rules |
| `main.js` | Create objects, inject dependencies, define actions | hold rules or markup |
| `sw.js` | Cache the app shell so it loads offline | intercept API calls |

## 4. Follow one action end-to-end: searching a new word

1. You type `serendipity`, press **Enter** → `ui/search.js` calls `onSubmit('serendipity')`.
2. `main.js → lookup()` bumps a request counter (`seq`), shows the busy bar, and calls `dict.lookup()`.
3. `dictionary.js` normalises + validates the word. Not in `words` (the in-memory Map) → calls the injected `lookupOnline(word)`.
4. `providers.js` tries `dictionaryapi.dev`; if it errors or has nothing it tries the next provider, then the next. It returns `found | not_found | failed`.
5. On `found`, the service builds an immutable entry, **persists first** (`store.put`), **then** updates its Map, then emits `change {kind:'added'}`.
6. Subscribers react independently: `sky.refresh()` (a new star grows in), `library.render()` (list + chips), the counter updates.
7. `lookup()` receives `{entry, origin:'web'}` and calls `folio.showEntry()`, `sky.flare()` (shockwave ring).
8. If a *newer* search started while step 4 was waiting, `seq` no longer matches and this result is discarded (no stale cards).

Errors travel as `DictError` objects with a `code` (`invalid`, `not_found`, `offline`, `upstream`, …). The service decides **what happened**; `ui/folio.js` decides **how to say it**.

## 5. Design decisions worth understanding

**Dependency injection instead of imports.** `createDictionary({ store, lookupOnline, seed })` receives its collaborators. In production they are IndexedDB and real HTTP; in `tests/dictionary.test.mjs` they are a `MemoryStore` and a 1-line fake. The same service code runs in Node with no browser. *Trade-off:* a little ceremony in `main.js`.

**Repository pattern for storage.** The rest of the app knows six methods (`getAll put putMany delete getMeta setMeta`). Moving to Firebase/Supabase later means writing one new class; nothing else changes. `MemoryStore` doubles as the safety net when IndexedDB is unavailable.

**Persist first, then update memory.** If the disk write fails, memory and screen never claim success. The in-memory `Map` makes reads (autocomplete on every keystroke) instant.

**Unidirectional data flow.** Data changes only through service methods → service emits `change` → views re-render from `dict.all()`. Views never edit their own copy of the data, so the list, the sky and the counter cannot disagree.

**Immutable entries.** Entries are `Object.freeze`d; "editing" replaces an entry with a new one. No view can mutate shared state by accident.

**Provider chain with a uniform contract.** Every provider returns `{meaning,type}` or `null` (definitively no such word) or throws (service failed). "Not found" and "broken" are different outcomes and are treated differently — only "broken" tries the next provider *and* only if every provider is broken do we call it a failure.

**Seed once, never again.** First visit loads `data/words-seed.js` and sets a `seeded` flag in the DB, so a word you delete never comes back.

**Offline by construction.** Saved words live in IndexedDB; the shell is cached by `sw.js` (network-first, cache fallback). Only *new* words need the internet.

**Deterministic sky.** A word's position is `hash(word)` fed to a seeded random generator — no positions are stored, and the sky is identical on every device/visit.

**Performance choices in `sky.js`:** glow sprites pre-rendered once per colour; constellation edges computed once per layout (with a spatial grid, ~O(n)) instead of every frame; device-pixel-ratio capped at 2; the loop idles when the tab is hidden; `prefers-reduced-motion` is respected.

**Accessibility:** ARIA combobox on search, `role=listbox` suggestions, native `<dialog>` (focus trap + Esc), `inert` on the closed panel, `aria-live` for status and toasts, visible focus rings.

**Security:** every dynamic string goes through `esc()` before `innerHTML`; toasts use `textContent`; CSV export neutralises spreadsheet formula injection; imports are validated row by row.

## 6. Where data lives, and the limits that come with it

- **IndexedDB**, in the visitor's browser: stores `words` (key = the word) and `meta` (`seeded`).
- **Not synced** across devices or browsers; clearing site data deletes it. → *Export JSON* is the backup, *Import* merges it back (never overwrites existing words).
- A different site/URL (e.g. `localhost` vs your GitHub Pages URL) is a different database.

If you ever need sync, the seam is `store.js`: add a class that talks to a backend, keep the same six methods.

## 7. How to extend it (each is a small, local change)

| Goal | Touch only |
|---|---|
| Add a dictionary website | `providers.js`: write `{name, lookup}`, add to `PROVIDERS` |
| Add a field (e.g. example sentence) | `makeEntry` callers in `dictionary.js`, the form in `ui/editor.js`, the card in `ui/folio.js` |
| Sync across devices | New class in `store.js` with the same six methods; swap in `createStore()` |
| New view (e.g. flashcards) | New `ui/` module that reads `dict.all()` and subscribes to `change`; wire it in `main.js` |
| New rule (e.g. word limits) | `dictionary.js` only — the UI shows whatever `DictError` says |
| Change look & feel | `css/style.css` (tokens at the top), `config.js` colours |

## 8. Testing strategy

- **Unit (Node, no browser):** `npm test` → `tests/dictionary.test.mjs` exercises the service with fakes: validation, seeding, library-vs-web, error mapping, add/edit/remove/undo, search ranking, import/export round-trip, CSV safety.
- **Why only the service?** It is where bugs hurt (data loss, wrong rules). Views are thin; they were checked in a real browser (search, autocomplete, add/edit/delete/undo, import/export, reload persistence, offline boot, mobile layout).

## 9. Deploying (GitHub Pages)

1. Push this folder to a repo (the files must be at the repo root).
2. *Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`*.
3. Open `https://<user>.github.io/<repo>/`.

All paths are relative, so it works under a repo sub-path. Locally use `python -m http.server 8000` (ES modules and service workers do not run from `file://`).
When you add a file the app imports, add it to `SHELL` in `sw.js` and bump `VERSION`.

## 10. Suggested reading order (≈ 45 minutes)

1. `js/events.js` → `js/config.js` (tiny; sets the vocabulary)
2. **`js/dictionary.js`** (the heart — read top to bottom, then its tests)
3. `tests/dictionary.test.mjs` (the best documentation of behaviour)
4. `js/store.js` then `js/providers.js` (the two adapters)
5. `js/main.js` (see how the pieces are wired and what "actions" are)
6. `js/ui/search.js` → `folio.js` → `library.js` → `editor.js`
7. `js/sky.js` (rendering; skim for the performance tricks)
8. `sw.js`, then `css/style.css` (tokens → components → responsive)

**Exercises that teach the architecture:** (a) add a 4th provider; (b) add an "example sentence" field end to end; (c) write a `LocalStorageStore` with the six methods and switch to it; (d) add a flashcard view that only subscribes to `change`.
