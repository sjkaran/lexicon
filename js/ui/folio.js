// ui/folio.js — the result card ("folio"). Three states: loading, entry, error.
// Buttons carry data-action="..." and are handled by ONE delegated listener,
// which calls into the `actions` object supplied by main.js.

import { esc, formatDate } from '../util.js';
import { typeColor } from '../config.js';

export function createFolio({ root, hero, actions }) {
  let currentWord = null;

  function paint(className, html, accent) {
    hero.classList.add('has-card');
    root.hidden = false;
    root.className = `folio ${className}`.trim();
    root.style.setProperty('--accent', accent ?? 'var(--gold)');
    root.innerHTML = html;
    root.classList.remove('show');
    void root.offsetWidth;                      // restart the entrance animation
    root.classList.add('show');
  }

  const button = (action, label, extra = '') => `<button class="pill ${extra}" data-action="${action}">${label}</button>`;

  root.addEventListener('click', (e) => {
    const target = e.target.closest('[data-action]');
    if (target && actions[target.dataset.action]) actions[target.dataset.action](currentWord);
  });

  return {
    current: () => currentWord,

    showLoading() {
      currentWord = null;
      paint('', '<div class="skeleton title"></div><div class="skeleton"></div><div class="skeleton short"></div>');
    },

    showEntry(entry, origin) {
      currentWord = entry.word;
      const color = typeColor(entry.type);
      const note = origin === 'web' ? '✦ newly discovered, now in your sky'
        : entry.source === 'user' ? 'coined by you' : 'from your library';
      const via = origin === 'web' && entry.provider ? `<span class="muted">via ${esc(entry.provider)}</span>` : '';
      paint('', `
        <h2 class="w">${esc(entry.word)}</h2>
        <div class="meta"><span class="chip" style="--c:${color}">${esc(entry.type)}</span><span>${note}</span>${via}</div>
        <p class="mean">${esc(entry.meaning)}</p>
        <p class="stamp">Added ${esc(formatDate(entry.createdAt))}</p>
        <div class="acts">
          ${button('speak', '🔊 Listen')}${button('copy', 'Copy')}${button('edit', 'Edit')}${button('remove', 'Delete', 'pill--danger')}
        </div>`, color);
    },

    showError(err, word) {
      currentWord = null;
      const code = err.code ?? 'unknown';
      let title = err.message, detail = '', buttons = '';
      if (code === 'not_found') {
        title = `“${word}” isn't in the dictionaries`;
        detail = 'Try another spelling — or coin it yourself.';
        buttons = button('define', '✦ Define it myself');
      } else if (code === 'offline') {
        detail = 'Nothing was saved.';
        buttons = button('retry', '↻ Try again');
      } else if (code === 'upstream') {
        title = "The dictionaries aren't answering";
        detail = (err.details ?? []).map((d) => `${d.provider}: ${d.message}`).join('\n') || 'Nothing was saved. Try again in a moment.';
        buttons = button('retry', '↻ Try again') + button('define', '✦ Define it myself');
      } else if (code !== 'invalid') {
        title = 'Something went wrong';
        detail = err.message;
        buttons = button('retry', '↻ Try again');
      }
      paint('folio--err', `<h2 class="w">${esc(title)}</h2><div class="meta">${esc(detail)}</div>${buttons ? `<div class="acts">${buttons}</div>` : ''}`);
    },

    clear() {
      currentWord = null;
      root.hidden = true;
      root.classList.remove('show');
      hero.classList.remove('has-card');
    },
  };
}
