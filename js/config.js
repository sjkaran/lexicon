// config.js — every tunable constant lives here, so nothing else has magic numbers.

export const APP_VERSION = '3.0.0';

// Network
export const REQUEST_TIMEOUT_MS = 8000;      // free dictionary services can be slow

// Validation limits
export const MAX_WORD_LENGTH = 100;
export const MAX_MEANING_LENGTH = 2000;

// Storage (IndexedDB)
export const DB_NAME = 'lexicon';
export const DB_VERSION = 1;

// Word types
export const DEFAULT_TYPE = 'Not Defined';
export const TYPE_OPTIONS = [
  'noun', 'verb', 'adjective', 'adverb', 'pronoun',
  'preposition', 'conjunction', 'interjection', DEFAULT_TYPE,
];
// The three main classes get clearly different glows: nouns warm, verbs white, adjectives blue.
export const TYPE_COLORS = {
  noun: '#ffb454',          // warm amber
  verb: '#f2f6ff',          // cool white
  adjective: '#6ea8ff',     // blue
  adverb: '#c79bff',        // violet
  pronoun: '#7fd1c7',       // teal
  preposition: '#ff8fa3',   // rose
  conjunction: '#8fd694',   // green
  interjection: '#ff9ad5',  // pink
};
export const FALLBACK_COLOR = '#8f8ba3';   // "Not Defined": a quiet grey-lavender so typed words stand out
export const typeColor = (type) => TYPE_COLORS[String(type ?? '').toLowerCase()] ?? FALLBACK_COLOR;
