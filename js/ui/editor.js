// ui/editor.js — the "Coin a word" / "Edit" modal (native <dialog>: focus trap + Esc for free).

import { TYPE_OPTIONS } from '../config.js';

export function createEditor({ dlg, dict, onSaved }) {
  const $ = (id) => dlg.querySelector(id);
  const form = $('#dlg-form'), title = $('#dlg-title'), wordEl = $('#dlg-word'), typeEl = $('#dlg-type');
  const meaningEl = $('#dlg-meaning'), errorEl = $('#dlg-error'), saveBtn = $('#dlg-save');
  let mode = 'create';

  function fillTypes(selected) {
    const options = TYPE_OPTIONS.includes(selected) ? TYPE_OPTIONS : [...TYPE_OPTIONS, selected];   // never drop an unusual type
    typeEl.innerHTML = options.map((t) => `<option value="${t.replace(/"/g, '&quot;')}">${t.replace(/</g, '&lt;')}</option>`).join('');
    typeEl.value = selected;
  }

  /** open({ mode: 'create', word? })  |  open({ mode: 'edit', entry }) */
  function open(options) {
    mode = options.mode;
    const entry = options.entry;
    title.textContent = mode === 'edit' ? 'Reshape a word' : 'Coin a word';
    wordEl.value = mode === 'edit' ? entry.word : (options.word ?? '');
    wordEl.disabled = mode === 'edit';
    fillTypes(mode === 'edit' ? entry.type : 'noun');
    meaningEl.value = mode === 'edit' ? entry.meaning : '';
    errorEl.textContent = '';
    saveBtn.disabled = false;
    dlg.showModal();
    (wordEl.value ? meaningEl : wordEl).focus();
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorEl.textContent = '';
    saveBtn.disabled = true;
    try {
      const fields = { meaning: meaningEl.value, type: typeEl.value };
      const entry = mode === 'edit' ? await dict.edit(wordEl.value, fields) : await dict.add({ word: wordEl.value, ...fields });
      dlg.close();
      onSaved(entry, mode);
    } catch (err) {
      errorEl.textContent = err.message || 'Could not save.';
      (err.code === 'exists' || /word|short|long|Type|symbols/i.test(err.message) ? wordEl : meaningEl).focus();
    } finally {
      saveBtn.disabled = false;
    }
  });

  // Enter submits from single-line fields; Ctrl/Cmd+Enter from the textarea.
  dlg.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target === meaningEl && (e.ctrlKey || e.metaKey)) { e.preventDefault(); form.requestSubmit(); }
  });
  $('#dlg-cancel').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });   // click on the backdrop

  return { open, isOpen: () => dlg.open };
}
