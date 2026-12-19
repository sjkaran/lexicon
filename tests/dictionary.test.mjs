// Unit tests for the service layer. Run:  node --test tests/
// No browser, no network, no IndexedDB: the service gets a MemoryStore and a fake lookup.
// That this is possible is the payoff of dependency injection (see ARCHITECTURE.md).

import test from 'node:test';
import assert from 'node:assert/strict';
import { createDictionary, normalizeWord, validateWord, DictError } from '../js/dictionary.js';
import { MemoryStore } from '../js/store.js';

const found = (meaning, type = 'noun') => async () => ({ status: 'found', meaning, type, provider: 'fake' });

async function make({ lookupOnline = found('a thing'), seed = [] } = {}) {
  const dict = createDictionary({ store: new MemoryStore(), lookupOnline, seed });
  await dict.init();
  return dict;
}
const code = (promise) => promise.then(() => null, (e) => e.code);

test('normalizeWord trims, lowercases, collapses spaces, fixes curly apostrophes', () => {
  assert.equal(normalizeWord('  Don’t   Stop '), "don't stop");
});

test('validateWord accepts words, hyphens, apostrophes, phrases; rejects symbols', () => {
  for (const ok of ['hello', 'well-known', "don't", 'ice cream', 'café', 'a1']) assert.equal(validateWord(ok), ok);
  for (const bad of ['', 'he!lo', '-start', 'end-', '<b>', 'x'.repeat(101)]) assert.throws(() => validateWord(bad), DictError);
});

test('seed words are planted once and not resurrected after deletion', async () => {
  const store = new MemoryStore();
  const seed = [{ word: 'alpha', meaning: 'first', type: null }, { word: 'beta', meaning: 'second', type: 'None' }];
  const a = createDictionary({ store, lookupOnline: found('x'), seed });
  await a.init();
  assert.equal(a.size, 2);
  assert.equal(a.get('alpha').type, 'Not Defined');          // null / 'None' are normalised
  await a.remove('alpha');
  const b = createDictionary({ store, lookupOnline: found('x'), seed });   // a "reload"
  await b.init();
  assert.equal(b.size, 1);
  assert.equal(b.has('alpha'), false);
});

test('lookup: library hit never touches the network', async () => {
  let calls = 0;
  const dict = await make({ lookupOnline: async () => { calls++; return { status: 'not_found' }; }, seed: [{ word: 'sun', meaning: 'star', type: 'noun' }] });
  const { origin } = await dict.lookup('  SUN ');
  assert.equal(origin, 'library');
  assert.equal(calls, 0);
});

test('lookup: web hit is saved, so the second lookup is local', async () => {
  let calls = 0;
  const dict = await make({ lookupOnline: async () => { calls++; return { status: 'found', meaning: 'm', type: 'verb', provider: 'p' }; } });
  assert.equal((await dict.lookup('run')).origin, 'web');
  assert.equal((await dict.lookup('run')).origin, 'library');
  assert.equal(calls, 1);
  assert.equal(dict.get('run').provider, 'p');
});

test('lookup: maps provider outcomes to error codes', async () => {
  assert.equal(await code((await make({ lookupOnline: async () => ({ status: 'not_found' }) })).lookup('zzz')), 'not_found');
  assert.equal(await code((await make({ lookupOnline: async () => ({ status: 'failed', errors: [], offline: true }) })).lookup('zzz')), 'offline');
  assert.equal(await code((await make({ lookupOnline: async () => ({ status: 'failed', errors: [], offline: false }) })).lookup('zzz')), 'upstream');
  assert.equal(await code((await make()).lookup('bad!')), 'invalid');
});

test('add / edit / remove / restore, with duplicate and missing checks', async () => {
  const dict = await make();
  const events = [];
  dict.on('change', (e) => events.push(e.kind));
  await dict.add({ word: 'Zorp', meaning: 'a test', type: 'noun' });
  assert.equal(await code(dict.add({ word: 'zorp', meaning: 'dup' })), 'exists');
  assert.equal(await code(dict.add({ word: 'new', meaning: '   ' })), 'invalid');
  await dict.edit('zorp', { meaning: 'edited', type: 'verb' });
  assert.equal(dict.get('zorp').meaning, 'edited');
  assert.equal(await code(dict.edit('nope', { meaning: 'x', type: 'noun' })), 'missing');
  const removed = await dict.remove('zorp');
  assert.equal(dict.has('zorp'), false);
  assert.equal(await code(dict.remove('zorp')), 'missing');
  await dict.restore(removed);
  assert.equal(dict.get('zorp').meaning, 'edited');
  assert.deepEqual(events, ['added', 'edited', 'removed', 'added']);   // 'loaded' fired inside init(), before we subscribed
});

test('search ranks prefix matches before substring matches', async () => {
  const dict = await make({ seed: ['stare', 'start', 'toast', 'xstar', 'moon'].map((word) => ({ word, meaning: 'm', type: 'noun' })) });
  assert.deepEqual(dict.search('sta').map((e) => e.word), ['stare', 'start', 'xstar']);   // prefix hits first, then 'contains'
  assert.deepEqual(dict.search('st').map((e) => e.word), ['stare', 'start', 'toast', 'xstar']);
  assert.deepEqual(dict.search(''), []);
});

test('export -> import round-trips; import merges without overwriting; reports bad rows', async () => {
  const a = await make();
  await a.add({ word: 'one', meaning: 'first', type: 'noun' });
  await a.add({ word: 'two', meaning: 'second', type: 'noun' });
  const json = a.exportJson();

  const b = await make();
  await b.add({ word: 'one', meaning: 'MINE', type: 'noun' });
  const report = await b.importJson(json);
  assert.deepEqual(report, { added: 1, skipped: 1, invalid: 0 });
  assert.equal(b.get('one').meaning, 'MINE');                 // existing word untouched
  assert.equal(b.get('two').meaning, 'second');

  const messy = JSON.stringify([{ word: 'ok', meaning: 'fine' }, { word: 'bad!', meaning: 'x' }, { word: 'nomean' }]);
  assert.deepEqual(await b.importJson(messy), { added: 1, skipped: 0, invalid: 2 });
  assert.equal(await code(b.importJson('not json')), 'invalid');
  assert.equal(await code(b.importJson('{"nope":1}')), 'invalid');
});

test('CSV export quotes cells and neutralises spreadsheet formulas', async () => {
  const dict = await make();
  await dict.add({ word: 'quote', meaning: 'she said "hi", then left', type: 'noun' });
  await dict.add({ word: 'evil', meaning: '=HYPERLINK("http://x")', type: 'noun' });
  const csv = dict.exportCsv();
  assert.match(csv, /"she said ""hi"", then left"/);
  assert.match(csv, /"'=HYPERLINK/);
  assert.ok(csv.startsWith('\ufeffword,type,meaning,source,added'));
});

test('seed upgrade: untouched starter words get new types; edited/deleted/user words are left alone', async () => {
  const store = new MemoryStore();
  const v1 = [{ word: 'alpha', meaning: 'a', type: null }, { word: 'beta', meaning: 'b', type: null }, { word: 'gamma', meaning: 'c', type: null }];
  const first = createDictionary({ store, lookupOnline: found('x'), seed: v1, seedVersion: 1 });
  await first.init();
  await first.edit('beta', { meaning: 'my own wording', type: 'Not Defined' });   // user edit
  await first.remove('gamma');                                                     // user delete
  await first.add({ word: 'mine', meaning: 'user word', type: 'Not Defined' });

  const v2 = [{ word: 'alpha', meaning: 'a', type: 'noun' }, { word: 'beta', meaning: 'b', type: 'verb' }, { word: 'gamma', meaning: 'c', type: 'noun' }];
  const second = createDictionary({ store, lookupOnline: found('x'), seed: v2, seedVersion: 2 });
  await second.init();
  assert.equal(second.get('alpha').type, 'noun');                // upgraded
  assert.equal(second.get('beta').type, 'Not Defined');          // edited -> untouched
  assert.equal(second.has('gamma'), false);                      // deleted -> not resurrected
  assert.equal(second.get('mine').type, 'Not Defined');          // user word -> untouched

  const third = createDictionary({ store, lookupOnline: found('x'), seed: v2, seedVersion: 2 });   // runs once only
  await third.init();
  assert.equal(third.get('alpha').type, 'noun');
});
