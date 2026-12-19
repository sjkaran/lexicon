// ui/library.js — the "constellation" side panel: list, filter, sort, type chips, backup buttons.
// Re-renders whenever the service emits "change" (wired in main.js).

import { esc } from '../util.js';
import { typeColor } from '../config.js';

export function createLibrary({ panel, scrim, toggleBtn, closeBtn, dict, onPick, onToggle, onAction }) {
  const $in = (sel) => panel.querySelector(sel);
  const listEl = $in('#list'), chipsEl = $in('#chips'), subEl = $in('#sub');
  const filterEl = $in('#filter'), sortEl = $in('#sort');

  const state = { text: '', type: null, sort: 'new', active: null };

  const sorters = {
    new: (a, b) => b.createdAt - a.createdAt,
    az: (a, b) => a.word.localeCompare(b.word),
    type: (a, b) => a.type.localeCompare(b.type) || a.word.localeCompare(b.word),
  };

  function render() {
    const all = dict.all();
    subEl.textContent = `${all.length} ${all.length === 1 ? 'star' : 'stars'}`;

    // type chips with counts
    const counts = new Map();
    for (const e of all) counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
    if (state.type && !counts.has(state.type)) state.type = null;          // that type vanished
    chipsEl.innerHTML = [...counts].sort((a, b) => b[1] - a[1]).map(([type, n]) =>
      `<button class="chip-btn" data-type="${esc(type)}" aria-pressed="${state.type === type}" style="--c:${typeColor(type)}"><i></i>${esc(type)} ${n}</button>`).join('');

    // filtered + sorted list
    const q = state.text.trim().toLowerCase();
    const rows = all
      .filter((e) => (!state.type || e.type === state.type) && (!q || e.word.includes(q) || e.meaning.toLowerCase().includes(q)))
      .sort(sorters[state.sort]);
    listEl.innerHTML = rows.length
      ? rows.map((e) => `<li class="item"><button data-word="${esc(e.word)}" style="--c:${typeColor(e.type)}" aria-current="${e.word === state.active}">
          <i class="dot"></i><span class="w">${esc(e.word)}</span><span class="t">${esc(e.type)}</span></button></li>`).join('')
      : `<li class="empty">${all.length ? 'No stars match that filter.' : 'Nothing yet — search a word to light your first star.'}</li>`;
  }

  // ── open / close ──────────────────────────────────────────────────────────
  const isOpen = () => panel.classList.contains('open');
  function setOpen(open) {
    panel.classList.toggle('open', open);
    panel.inert = !open;                                     // closed panel can't take focus
    toggleBtn.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('panel-open', open);
    scrim.hidden = !(open && window.innerWidth < 1000);      // dim the page only when the panel overlays it
    onToggle(open);
  }

  toggleBtn.addEventListener('click', () => setOpen(!isOpen()));
  closeBtn.addEventListener('click', () => { setOpen(false); toggleBtn.focus(); });
  scrim.addEventListener('click', () => setOpen(false));
  window.addEventListener('resize', () => { scrim.hidden = !(isOpen() && window.innerWidth < 1000); });

  // ── interactions ──────────────────────────────────────────────────────────
  listEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-word]');
    if (!btn) return;
    if (window.innerWidth < 1000) setOpen(false);
    onPick(btn.dataset.word);
  });
  chipsEl.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-type]');
    if (!chip) return;
    state.type = state.type === chip.dataset.type ? null : chip.dataset.type;
    render();
  });
  filterEl.addEventListener('input', () => { state.text = filterEl.value; render(); });
  sortEl.addEventListener('change', () => { state.sort = sortEl.value; render(); });
  panel.querySelector('.panel__actions').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b) onAction(b.dataset.act);
  });

  return {
    render, setOpen, isOpen,
    setActive(word) { state.active = word; render(); },
  };
}
