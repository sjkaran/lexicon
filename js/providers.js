// providers.js — ONLINE LOOKUP LAYER (talks to the internet, knows nothing about the UI or storage).
//
// A provider is { name, lookup(word) }. lookup() returns
//     { meaning, type }  -> found
//     null               -> the service answered: it has no such word
// or THROWS ProviderError for timeouts, network failures, HTTP errors, bad payloads.
// lookupOnline() tries providers in order and falls back to the next one.
// To add a service: write one object, add it to PROVIDERS. Done.

import { REQUEST_TIMEOUT_MS, DEFAULT_TYPE } from './config.js';

export class ProviderError extends Error {
  constructor(kind, message, cause) {
    super(message, { cause });
    this.name = 'ProviderError';
    this.kind = kind;                    // 'timeout' | 'network' | 'http' | 'format'
  }
}

/** GET + parse JSON with a timeout. 404 -> null ("no such word"). Everything else odd throws. */
async function getJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response;
  try {
    response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
  } catch (err) {
    const timedOut = err?.name === 'AbortError';
    throw new ProviderError(timedOut ? 'timeout' : 'network', timedOut ? 'timed out' : 'could not connect', err);
  } finally {
    clearTimeout(timer);
  }
  if (response.status === 404) return null;
  if (!response.ok) throw new ProviderError('http', `HTTP ${response.status}`);
  try {
    return await response.json();
  } catch (err) {
    throw new ProviderError('format', 'unexpected response format', err);
  }
}

const partOfSpeech = (value) => String(value ?? '').trim().toLowerCase() || DEFAULT_TYPE;

const stripHtml = (html) =>
  (new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '').replace(/\s+/g, ' ').trim();

const dictionaryApiDev = {
  name: 'dictionaryapi.dev',
  async lookup(word) {
    const data = await getJson(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
    if (data === null) return null;
    if (!Array.isArray(data)) throw new ProviderError('format', 'unexpected response format');
    for (const entry of data)
      for (const block of entry.meanings ?? [])
        for (const d of block.definitions ?? []) {
          const meaning = String(d.definition ?? '').trim();
          if (meaning) return { meaning, type: partOfSpeech(block.partOfSpeech) };
        }
    return null;
  },
};

const freeDictionaryApi = {
  name: 'freedictionaryapi.com',
  async lookup(word) {
    const data = await getJson(`https://freedictionaryapi.com/api/v1/entries/en/${encodeURIComponent(word)}`);
    // Unknown words may be a 404 or a 200 with no entries: both mean "not found".
    for (const entry of data?.entries ?? [])
      for (const sense of entry.senses ?? []) {
        const meaning = String(sense.definition ?? '').trim();
        if (meaning) return { meaning, type: partOfSpeech(entry.partOfSpeech) };
      }
    return null;
  },
};

// Wiktionary's REST API sends CORS headers, which makes it a dependable last resort from a browser.
const wiktionary = {
  name: 'wiktionary.org',
  async lookup(word) {
    const data = await getJson(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`);
    for (const block of data?.en ?? [])
      for (const d of block.definitions ?? []) {
        const meaning = stripHtml(String(d.definition ?? ''));
        if (meaning) return { meaning, type: partOfSpeech(block.partOfSpeech) };
      }
    return null;
  },
};

export const PROVIDERS = [dictionaryApiDev, freeDictionaryApi, wiktionary];

/**
 * Ask providers in order; the first that has the word wins.
 * Returns one of:
 *   { status: 'found', meaning, type, provider }
 *   { status: 'not_found' }                    at least one service answered "no such word"
 *   { status: 'failed', errors, offline }      every service failed (why is in `errors`)
 */
export async function lookupOnline(word, providers = PROVIDERS) {
  const errors = [];
  let notFound = false;
  for (const provider of providers) {
    try {
      const hit = await provider.lookup(word);
      if (hit) return { status: 'found', ...hit, provider: provider.name };
      notFound = true;
    } catch (err) {
      errors.push({ provider: provider.name, kind: err.kind ?? 'unknown', message: err.message });
      console.warn(`[lookup] ${provider.name} failed for "${word}":`, err);
    }
  }
  if (notFound) return { status: 'not_found' };
  return { status: 'failed', errors, offline: typeof navigator !== 'undefined' && navigator.onLine === false };
}
