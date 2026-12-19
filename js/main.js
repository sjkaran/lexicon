// main.js — COMPOSITION ROOT. The only file that knows about every other file.
//
// It builds the objects (store -> service -> UI pieces), hands each one exactly the
// collaborators it needs, and defines the app's "actions" (what happens when the user
// does something). No business rules live here — those are in dictionary.js.
//
//   store.js ─┐
//   providers.js ─┴─> dictionary.js (service) ──emits "change"──> sky.js · ui/library.js · counter
//                          ▲
//   ui/search · folio · editor ──(call actions in this file)──┘

import { createStore } from './store.js';
import { createDictionary } from './dictionary.js';
import { lookupOnline } from './providers.js';
import seed, { SEED_VERSION } from '../data/words-seed.js';
import { createSky } from './sky.js';
import { createToaster } from './ui/toast.js';
import { createSearch } from './ui/search.js';
import { createFolio } from './ui/folio.js';
import { createLibrary } from './ui/library.js';
import { createEditor } from './ui/editor.js';
import { $, download } from './util.js';

// Tiny guarded wrapper: localStorage can throw (private mode, blocked cookies).
const prefs = {
  get: (k) => { try { return localStorage.getItem(`lexicon.${k}`); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(`lexicon.${k}`, v); } catch { /* ignore */ } },
};

async function boot() {
  const toaster = createToaster($('#toasts'));

  // 1 ── data layer
  const store = await createStore();
  const dict = createDictionary({ store, lookupOnline, seed, seedVersion: SEED_VERSION });
  await dict.init();

  // 2 ── view pieces (some need `actions`, which is defined below; they only call it later)
  const actions = {};
  const sky = createSky($('#sky'), { getWords: () => dict.all(), onPick: (w) => lookup(w), tipEl: $('#tip') });
  const search = createSearch({
    input: $('#q'), listbox: $('#suggest'), wrapper: $('#search'), hintEl: $('#hint'), dict,
    onSubmit: (value) => lookup(value),
  });
  const folio = createFolio({ root: $('#folio'), hero: $('#hero'), actions });
  const editor = createEditor({
    dlg: $('#dlg'), dict,
    onSaved: (entry, mode) => { toaster.show(mode === 'edit' ? 'Word reshaped' : 'A new star is born'); lookup(entry.word); },
  });
  const syncInset = () => sky.setInset(library.isOpen() && innerWidth >= 1000 ? $('#panel').offsetWidth : 0);
  const library = createLibrary({
    panel: $('#panel'), scrim: $('#scrim'), toggleBtn: $('#btn-lib'), closeBtn: $('#btn-close'), dict,
    onPick: (w) => lookup(w),
    onToggle: (open) => { syncInset(); prefs.set('panel', open ? '1' : '0'); },
    onAction: (act) => actions[act]?.(),
  });

  // 3 ── react to data changes (the service never calls the UI; the UI subscribes)
  let askedPersist = false;
  dict.on('change', ({ kind }) => {
    $('#count').textContent = dict.size;
    sky.refresh();
    library.render();
    if ((kind === 'added' || kind === 'imported') && !askedPersist) { askedPersist = true; requestPersistence(); }
  });
  $('#count').textContent = dict.size;
  sky.refresh();
  library.render();

  // 4 ── actions: everything the user can do
  let seq = 0;
  async function lookup(raw) {
    const word = String(raw ?? '').trim();
    if (!word) return;
    const mine = ++seq;                                   // newer searches cancel older ones' results
    search.setValue(word);
    search.setBusy(true);
    const slow = setTimeout(() => { if (mine === seq) folio.showLoading(); }, 160);   // skeleton only if it's actually slow
    try {
      const { entry, origin } = await dict.lookup(word);
      if (mine !== seq) return;
      folio.showEntry(entry, origin);
      search.setValue(entry.word);
      search.setHint('');
      sky.setFocus(entry.word);
      library.setActive(entry.word);
      if (origin === 'web') sky.flare(entry.word);
    } catch (err) {
      if (mine !== seq) return;
      if (!(err.code)) console.error(err);
      sky.setFocus(null);
      folio.showError(err, word);
    } finally {
      clearTimeout(slow);
      if (mine === seq) search.setBusy(false);
    }
  }

  Object.assign(actions, {
    speak(word) {
      if (!('speechSynthesis' in window)) return toaster.show('Speech is not supported in this browser');
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(word);
      u.lang = 'en-US'; u.rate = 0.9;
      speechSynthesis.speak(u);
    },
    async copy(word) {
      const e = dict.get(word);
      try { await navigator.clipboard.writeText(`${e.word} (${e.type}) — ${e.meaning}`); toaster.show('Copied'); }
      catch { toaster.show('Could not copy'); }
    },
    edit: (word) => editor.open({ mode: 'edit', entry: dict.get(word) }),
    define: () => editor.open({ mode: 'create', word: search.value().trim() }),
    retry: () => lookup(search.value()),
    async remove(word) {
      try {
        const removed = await dict.remove(word);
        folio.clear(); search.setValue(''); sky.setFocus(null); library.setActive(null);
        toaster.show(`“${word}” removed`, {
          timeout: 7000,
          action: { label: 'Undo', onClick: async () => { await dict.restore(removed); lookup(removed.word); } },
        });
      } catch (err) { toaster.show(err.message); }
    },
    surprise() {
      const pool = dict.all().filter((e) => e.word !== folio.current());
      if (!pool.length) return toaster.show('Your sky is empty — search a word first');
      lookup(pool[Math.floor(Math.random() * pool.length)].word);
    },
    'export-json': () => download(`lexicon-${new Date().toISOString().slice(0, 10)}.json`, dict.exportJson(), 'application/json'),
    'export-csv': () => download(`lexicon-${new Date().toISOString().slice(0, 10)}.csv`, dict.exportCsv(), 'text/csv;charset=utf-8'),
    import: () => $('#file').click(),
  });

  // 5 ── page-level wiring
  $('#btn-add').addEventListener('click', () => editor.open({ mode: 'create', word: search.value().trim() }));
  $('#btn-surprise').addEventListener('click', () => actions.surprise());
  $('#file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';                                  // allow re-importing the same file
    if (!file) return;
    try {
      const { added, skipped, invalid } = await dict.importJson(await file.text());
      toaster.show(`Imported ${added} word${added === 1 ? '' : 's'}` + (skipped ? ` · ${skipped} already here` : '') + (invalid ? ` · ${invalid} invalid` : ''), { timeout: 6000 });
    } catch (err) { toaster.show(err.message); }
  });

  addEventListener('keydown', (e) => {
    if (editor.isOpen()) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); search.focus(); }
    else if (e.key === 'Escape' && library.isOpen()) { library.setOpen(false); }
  });
  addEventListener('resize', syncInset);

  // Open the panel by default on wide screens (unless the visitor closed it last time).
  library.setOpen(prefs.get('panel') === null ? innerWidth >= 1000 : prefs.get('panel') === '1' && innerWidth >= 1000);

  // 6 ── storage status, connectivity, install, offline support
  const storageNote = $('#storage');
  async function showStorageNote() {
    if (!store.persistent) { storageNote.textContent = '⚠ Private mode: words are kept only until you close this tab. Export to keep them.'; return; }
    const durable = await navigator.storage?.persisted?.().catch(() => false);
    storageNote.textContent = durable
      ? 'Stored permanently in this browser. Export now and then as a backup.'
      : 'Stored in this browser (not synced between devices). Export now and then as a backup.';
  }
  async function requestPersistence() { try { await navigator.storage?.persist?.(); } catch { /* ignore */ } showStorageNote(); }
  showStorageNote();

  const net = $('#net');
  const syncNet = () => { net.hidden = navigator.onLine; };
  addEventListener('online', syncNet); addEventListener('offline', syncNet); syncNet();

  let installEvent = null;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; $('#btn-install').hidden = false; });
  $('#btn-install').addEventListener('click', async () => { if (!installEvent) return; installEvent.prompt(); await installEvent.userChoice; installEvent = null; $('#btn-install').hidden = true; });
  addEventListener('appinstalled', () => { $('#btn-install').hidden = true; });

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
    navigator.serviceWorker.register('sw.js').catch((err) => console.warn('[sw] registration failed', err));
  }

  document.documentElement.dataset.ready = 'true';       // handy hook for tests
}

boot().catch((err) => {
  console.error('[boot]', err);
  const hint = document.getElementById('hint');
  if (hint) hint.textContent = 'Something went wrong while starting. Please reload the page.';
});
