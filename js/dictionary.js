// dictionary.js — DOMAIN / SERVICE LAYER. This is the brain of the app.
//
// It owns the rules (what is a valid word? what happens on lookup? on delete?) and
// coordinates two collaborators that are INJECTED, never imported:
//     store        -> where words are saved           (see store.js)
//     lookupOnline -> where unknown words come from   (see providers.js)
// It touches no DOM, no fetch, no IndexedDB directly, so it runs unchanged in Node
// (see tests/dictionary.test.mjs) and can be tested with fakes.
//
// Whenever data changes it emits "change"; the UI and the sky redraw in response.

import { DEFAULT_TYPE, MAX_WORD_LENGTH, MAX_MEANING_LENGTH } from './config.js';
import { createEmitter } from './events.js';

/** Errors the UI can show. `code` drives presentation; `message` is human-readable. */
export class DictError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'DictError';
    this.code = code;     // 'invalid' | 'exists' | 'missing' | 'not_found' | 'offline' | 'upstream'
    this.details = details;
  }
}

// ── Pure helpers (exported for tests and for the search box) ─────────────────
const WORD_PATTERN = /^[\p{L}\p{N}]+(?:[-' ][\p{L}\p{N}]+)*$/u;   // letters/digits, joined by - ' or a space

export const normalizeWord = (raw) =>
  String(raw ?? '').normalize('NFC').replace(/[’‘]/g, "'").trim().replace(/\s+/g, ' ').toLowerCase();

export function validateWord(word) {
  if (!word) throw new DictError('invalid', 'Type a word first.');
  if (word.length > MAX_WORD_LENGTH) throw new DictError('invalid', 'That word is too long.');
  if (!WORD_PATTERN.test(word)) {
    throw new DictError('invalid', 'Use letters, digits, hyphens or apostrophes — no other symbols.');
  }
  return word;
}

export function normalizeType(raw) {
  const value = String(raw ?? '').trim().toLowerCase();
  return !value || value === 'none' || value === 'not defined' ? DEFAULT_TYPE : value;
}

function validateMeaning(raw) {
  const meaning = String(raw ?? '').trim();
  if (!meaning) throw new DictError('invalid', 'Please write a meaning.');
  if (meaning.length > MAX_MEANING_LENGTH) {
    throw new DictError('invalid', `Keep the meaning under ${MAX_MEANING_LENGTH} characters.`);
  }
  return meaning;
}

/** Entries are frozen: the only way to change one is to replace it through the service. */
const makeEntry = (fields) => Object.freeze({ ...fields });

const csvCell = (value) => {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;     // stop spreadsheet formula injection
  return `"${text.replace(/"/g, '""')}"`;
};

// ── The service ──────────────────────────────────────────────────────────────
export function createDictionary({ store, lookupOnline, seed = [], seedVersion = 1, now = Date.now }) {
  const bus = createEmitter();
  const words = new Map();                         // in-memory index: word -> entry (reads are instant)

  const sorted = () => [...words.values()].sort((a, b) => a.createdAt - b.createdAt);

  async function save(entry) {
    await store.put(entry);                        // persist first; only then update memory
    words.set(entry.word, entry);
  }

  return {
    on: bus.on,

    /** Load saved words. On a visitor's very first run, plant the starter words (once, ever). */
    async init() {
      if (!(await store.getMeta('seeded'))) {
        const base = now();
        const starter = [];
        seed.forEach((s, i) => {
          try {
            starter.push(makeEntry({
              word: validateWord(normalizeWord(s.word)), meaning: validateMeaning(s.meaning),
              type: normalizeType(s.type), source: 'seed',
              createdAt: base - (seed.length - i), updatedAt: base - (seed.length - i),
            }));
          } catch { /* skip malformed seed rows */ }
        });
        await store.putMany(starter);
        await store.setMeta('seeded', true);       // so words the user deletes never come back
        await store.setMeta('seedVersion', seedVersion);
      }
      for (const entry of await store.getAll()) words.set(entry.word, makeEntry(entry));

      // Starter list got better since this browser planted it? Upgrade the starter words the user
      // never touched (source 'seed', never edited). Edited, deleted or added words are left alone.
      if (((await store.getMeta('seedVersion')) ?? 1) < seedVersion) {
        const upgraded = [];
        for (const s of seed) {
          const word = normalizeWord(s.word);
          const current = words.get(word);
          const type = normalizeType(s.type);
          if (current && current.source === 'seed' && current.updatedAt === current.createdAt && current.type !== type) {
            upgraded.push(makeEntry({ ...current, type }));
          }
        }
        if (upgraded.length) {
          await store.putMany(upgraded);
          for (const e of upgraded) words.set(e.word, e);
        }
        await store.setMeta('seedVersion', seedVersion);
      }
      bus.emit('change', { kind: 'loaded' });
    },

    all: sorted,
    get: (word) => words.get(normalizeWord(word)),
    has: (word) => words.has(normalizeWord(word)),
    get size() { return words.size; },

    /** Local autocomplete: prefix matches first, then "contains", alphabetical within each. */
    search(query, limit = 6) {
      const q = normalizeWord(query);
      if (!q) return [];
      const starts = [], contains = [];
      for (const entry of words.values()) {
        if (entry.word.startsWith(q)) starts.push(entry);
        else if (entry.word.includes(q)) contains.push(entry);
      }
      const byWord = (a, b) => a.word.localeCompare(b.word);
      return [...starts.sort(byWord), ...contains.sort(byWord)].slice(0, limit);
    },

    /**
     * THE main flow:  library first -> else ask the internet -> save what we learn.
     * Resolves { entry, origin: 'library' | 'web' }; throws DictError otherwise.
     */
    async lookup(raw) {
      const word = validateWord(normalizeWord(raw));
      const local = words.get(word);
      if (local) return { entry: local, origin: 'library' };

      const result = await lookupOnline(word);
      if (result.status === 'found') {
        const t = now();
        const entry = makeEntry({
          word, meaning: result.meaning, type: normalizeType(result.type),
          source: 'web', provider: result.provider, createdAt: t, updatedAt: t,
        });
        await save(entry);
        bus.emit('change', { kind: 'added', word, origin: 'web' });
        return { entry, origin: 'web' };
      }
      if (result.status === 'not_found') throw new DictError('not_found', 'Word not found.');
      throw new DictError(
        result.offline ? 'offline' : 'upstream',
        result.offline
          ? "You're offline. Saved words still work; new ones need a connection."
          : 'The dictionary services did not respond.',
        result.errors,
      );
    },

    /** A word the user defines themselves ("Coin a word"). */
    async add({ word: raw, meaning: rawMeaning, type }) {
      const word = validateWord(normalizeWord(raw));
      const meaning = validateMeaning(rawMeaning);
      if (words.has(word)) throw new DictError('exists', 'That word already exists.');
      const t = now();
      const entry = makeEntry({ word, meaning, type: normalizeType(type), source: 'user', createdAt: t, updatedAt: t });
      await save(entry);
      bus.emit('change', { kind: 'added', word, origin: 'user' });
      return entry;
    },

    async edit(raw, { meaning, type }) {
      const word = normalizeWord(raw);
      const current = words.get(word);
      if (!current) throw new DictError('missing', 'Word not found.');
      const entry = makeEntry({ ...current, meaning: validateMeaning(meaning), type: normalizeType(type), updatedAt: now() });
      await save(entry);
      bus.emit('change', { kind: 'edited', word });
      return entry;
    },

    /** Returns the removed entry so the caller can offer "Undo" via restore(). */
    async remove(raw) {
      const word = normalizeWord(raw);
      const entry = words.get(word);
      if (!entry) throw new DictError('missing', 'Word not found.');
      await store.delete(word);
      words.delete(word);
      bus.emit('change', { kind: 'removed', word });
      return entry;
    },

    async restore(entry) {
      await save(makeEntry(entry));
      bus.emit('change', { kind: 'added', word: entry.word, origin: 'restore' });
    },

    // ── Backup / restore ─────────────────────────────────────────────────────
    exportJson() {
      return JSON.stringify({ app: 'lexicon', version: 1, exportedAt: new Date(now()).toISOString(), words: sorted() }, null, 2);
    },

    exportCsv() {
      const rows = sorted().map((e) =>
        [e.word, e.type, e.meaning, e.source, new Date(e.createdAt).toISOString().slice(0, 10)].map(csvCell).join(','));
      return '\ufeff' + ['word,type,meaning,source,added', ...rows].join('\r\n');   // BOM so Excel reads UTF-8
    },

    /** Merge a Lexicon export (or a bare array of words) into the library. Never overwrites existing words. */
    async importJson(text) {
      let data;
      try { data = JSON.parse(text); } catch { throw new DictError('invalid', 'That file is not valid JSON.'); }
      const list = Array.isArray(data) ? data : data?.words;
      if (!Array.isArray(list)) throw new DictError('invalid', 'No word list found in that file.');

      const incoming = new Map();
      let skipped = 0, invalid = 0;
      for (const raw of list) {
        try {
          const word = validateWord(normalizeWord(raw?.word));
          const meaning = validateMeaning(raw?.meaning);
          if (words.has(word) || incoming.has(word)) { skipped++; continue; }
          const t = Number.isFinite(raw.createdAt) ? raw.createdAt : now();
          incoming.set(word, makeEntry({
            word, meaning, type: normalizeType(raw.type), source: raw.source === 'user' ? 'user' : 'web',
            provider: raw.provider, createdAt: t, updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : t,
          }));
        } catch { invalid++; }
      }
      if (incoming.size) {
        await store.putMany([...incoming.values()]);
        for (const [word, entry] of incoming) words.set(word, entry);
        bus.emit('change', { kind: 'imported', count: incoming.size });
      }
      return { added: incoming.size, skipped, invalid };
    },
  };
}
