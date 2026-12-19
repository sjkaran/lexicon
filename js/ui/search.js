// ui/search.js — the big search box + local autocomplete (ARIA combobox pattern).
// It asks the service for matches (dict.search) and reports submissions upward (onSubmit).
// It never performs a lookup itself.

import { esc } from '../util.js';
import { typeColor } from '../config.js';

export function createSearch({ input, listbox, wrapper, hintEl, dict, onSubmit }) {
  let items = [];
  let active = -1;

  const isOpen = () => !listbox.hidden;

  function close() {
    listbox.hidden = true;
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function highlight(index) {
    active = index;
    [...listbox.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === index)));
    if (index >= 0) input.setAttribute('aria-activedescendant', `sg-${index}`);
    else input.removeAttribute('aria-activedescendant');
  }

  function update() {
    items = dict.search(input.value);
    // Nothing to suggest, or the only match is exactly what's typed: stay out of the way.
    if (!items.length || (items.length === 1 && items[0].word === input.value.trim().toLowerCase())) return close();
    listbox.innerHTML = items.map((e, i) =>
      `<li role="option" id="sg-${i}" data-word="${esc(e.word)}" aria-selected="false" style="--c:${typeColor(e.type)}">
         <i class="dot"></i><span class="w">${esc(e.word)}</span><span class="t">${esc(e.type)}</span></li>`).join('');
    listbox.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    active = -1;
  }

  function submit(value) {
    close();
    onSubmit(value);
  }

  input.addEventListener('input', update);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!isOpen()) update();
      if (!isOpen()) return;
      e.preventDefault();
      const n = items.length;
      highlight(e.key === 'ArrowDown' ? (active + 1) % n : (active - 1 + n) % n);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      submit(active >= 0 ? items[active].word : input.value);
    } else if (e.key === 'Escape' && isOpen()) {
      e.stopPropagation();                      // first Esc closes suggestions only
      close();
    }
  });
  input.addEventListener('blur', close);
  // mousedown would blur the input before "click" fires; prevent that so the click lands.
  listbox.addEventListener('mousedown', (e) => e.preventDefault());
  listbox.addEventListener('click', (e) => {
    const li = e.target.closest('li[data-word]');
    if (li) submit(li.dataset.word);
  });

  return {
    focus() { input.focus(); input.select(); },
    value: () => input.value,
    setValue(v) { input.value = v; close(); },
    setBusy(busy) { wrapper.classList.toggle('busy', busy); },
    setHint(text) { hintEl.textContent = text; },
  };
}
