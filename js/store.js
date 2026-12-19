// store.js — PERSISTENCE LAYER.
// The rest of the app only knows this tiny interface (a "repository"):
//     getAll() put(entry) putMany(list) delete(word) getMeta(key) setMeta(key, value)
// Swap IndexedDB for anything else (a server, Firebase...) by writing another class
// with the same six methods. Nothing above this file would change.

import { DB_NAME, DB_VERSION } from './config.js';

/** In-memory fallback: same interface, nothing survives a reload. Also used in unit tests. */
export class MemoryStore {
  persistent = false;
  #words = new Map();
  #meta = new Map();
  async getAll() { return structuredClone([...this.#words.values()]); }
  async put(entry) { this.#words.set(entry.word, structuredClone(entry)); }
  async putMany(list) { for (const e of list) this.#words.set(e.word, structuredClone(e)); }
  async delete(word) { this.#words.delete(word); }
  async getMeta(key) { return this.#meta.get(key); }
  async setMeta(key, value) { this.#meta.set(key, value); }
}

const promisify = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

class IdbStore {
  persistent = true;
  constructor(db) {
    this.db = db;
    db.onversionchange = () => db.close();   // let a newer tab upgrade the schema
  }

  /** Run `fn(objectStore)` inside one transaction and wait until it has fully committed. */
  async #run(storeName, mode, fn) {
    const tx = this.db.transaction(storeName, mode);
    const committed = new Promise((resolve, reject) => {   // attach BEFORE doing any work
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
    });
    const result = await fn(tx.objectStore(storeName));
    await committed;
    return result;
  }

  getAll() { return this.#run('words', 'readonly', (s) => promisify(s.getAll())); }
  put(entry) { return this.#run('words', 'readwrite', (s) => { s.put(entry); }); }
  putMany(list) { return this.#run('words', 'readwrite', (s) => { for (const e of list) s.put(e); }); }
  delete(word) { return this.#run('words', 'readwrite', (s) => { s.delete(word); }); }
  getMeta(key) { return this.#run('meta', 'readonly', (s) => promisify(s.get(key))); }
  setMeta(key, value) { return this.#run('meta', 'readwrite', (s) => { s.put(value, key); }); }
}

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB is unavailable'));
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {          // runs once per schema version
      const db = request.result;
      if (!db.objectStoreNames.contains('words')) db.createObjectStore('words', { keyPath: 'word' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Database upgrade blocked by another tab'));
  });
}

/** Prefer IndexedDB; degrade to memory (e.g. some private-browsing modes) instead of crashing. */
export async function createStore() {
  try {
    return new IdbStore(await openDb());
  } catch (err) {
    console.warn('[store] falling back to memory:', err);
    return new MemoryStore();
  }
}
