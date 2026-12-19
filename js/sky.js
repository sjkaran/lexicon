// sky.js — THE STARFIELD (canvas renderer). A pure "view": it never changes data.
//
//   in:  getWords() -> entries to draw          (it asks; it doesn't import the service)
//   out: onPick(word) when a star is clicked
//
// Every word gets a stable position from hash(word), so your sky looks the same every visit.
// Per-frame work is kept light: glow sprites are pre-rendered once per colour, and the
// constellation lines are computed once per layout (not once per frame).

import { typeColor } from './config.js';
import { hash, mulberry32, prefersReducedMotion } from './util.js';

const PARALLAX = 40;           // px a star shifts when the pointer crosses the whole screen
const CELL = 0.25;             // spatial-grid cell size (normalised units) for neighbour search
const LINK_MAX_DIST2 = 0.06;   // squared distance under which same-type stars are joined

export function createSky(canvas, { getWords, onPick, tipEl }) {
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, dpr = 1;
  let inset = 0, insetTarget = 0;                      // px reserved for the side panel (animated)
  let stars = [], edges = [], dust = [], flares = [], meteors = [];
  let known = new Set(), ready = false;
  const born = new Map();                              // word -> timestamp it appeared (grow-in animation)
  let px = 0, py = 0, tx = 0, ty = 0;                  // parallax: current and target, -0.5..0.5
  let hover = null, focusWord = null;
  let T = 0, last = performance.now(), nextMeteor = 5;
  const reduced = prefersReducedMotion();

  // ── glow sprites: draw the soft halo once per colour, then just blit it ────
  const sprites = new Map();
  function sprite(color) {
    let c = sprites.get(color);
    if (!c) {
      c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d');
      const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      grad.addColorStop(0, color + 'bb'); grad.addColorStop(0.22, color + '55'); grad.addColorStop(1, color + '00');
      g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
      sprites.set(color, c);
    }
    return c;
  }

  // ── layout: words -> stars, then constellation edges ───────────────────────
  function layout() {
    stars = getWords().map((w) => {
      const r = mulberry32(hash(w.word));
      return { w, x: 0.06 + r() * 0.88, y: 0.13 + r() * 0.77, size: 1.7 + Math.min(String(w.meaning).length / 80, 1.6),   // small & tidy: 1.7–3.3
               color: typeColor(w.type), phase: r() * 6.28, born: born.get(w.word) };
    });

    // Link each star to its nearest same-type neighbour. A grid keeps this ~O(n), not O(n²).
    const grid = new Map();
    const key = (cx, cy) => cx * 1000 + cy;
    for (const s of stars) {
      s.cx = Math.floor(s.x / CELL); s.cy = Math.floor(s.y / CELL);
      const k = key(s.cx, s.cy);
      (grid.get(k) ?? grid.set(k, []).get(k)).push(s);
    }
    edges = [];
    for (const s of stars) {
      let best = null, bestD = LINK_MAX_DIST2;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++)
        for (const o of grid.get(key(s.cx + dx, s.cy + dy)) ?? []) {
          if (o === s || o.w.type !== s.w.type) continue;
          const d = (o.x - s.x) ** 2 + (o.y - s.y) ** 2;
          if (d < bestD) { bestD = d; best = o; }
        }
      if (best) edges.push([s, best]);
    }
  }

  const availW = () => Math.max(W - inset, 160);
  const pos = (s, k = 1) => [s.x * availW() - px * PARALLAX * k, s.y * H - py * PARALLAX * k];

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);   // 3x screens don't need 3x pixels for soft glows
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const r = mulberry32(7);
    dust = Array.from({ length: Math.min(260, Math.round((W * H) / 6000)) }, () => ({ x: r(), y: r(), z: r() * 0.8 + 0.2, p: r() * 6 }));
  }

  // ── hit-testing & tooltip ──────────────────────────────────────────────────
  function starAt(clientX, clientY, radius) {
    let best = null, bestD = radius;
    for (const s of stars) {
      const [x, y] = pos(s);
      const d = Math.hypot(x - clientX, y - clientY);
      if (d < bestD) { bestD = d; best = s; }
    }
    return best;
  }
  function setHover(s, e) {
    hover = s;
    if (s && e) {
      tipEl.textContent = s.w.word;
      tipEl.style.cssText = `left:${e.clientX}px;top:${e.clientY}px;color:${s.color};opacity:1`;
    } else tipEl.style.opacity = 0;
    canvas.style.cursor = s ? 'pointer' : '';
  }
  const hitRadius = (e) => (e.pointerType === 'touch' ? 26 : 16);

  canvas.addEventListener('pointermove', (e) => setHover(starAt(e.clientX, e.clientY, hitRadius(e)), e));
  canvas.addEventListener('pointerleave', () => setHover(null));
  canvas.addEventListener('click', (e) => {
    const s = starAt(e.clientX, e.clientY, hitRadius(e));
    if (s) onPick(s.w.word);
  });
  window.addEventListener('pointermove', (e) => {
    if (reduced) return;
    tx = e.clientX / W - 0.5; ty = e.clientY / H - 0.5;
  });
  window.addEventListener('resize', resize);

  // ── drawing ────────────────────────────────────────────────────────────────
  const easeOutBack = (t) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2;

  function drawFrame(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (!reduced) T += dt;
    px += (tx - px) * 0.06; py += (ty - py) * 0.06;    // smooth parallax
    inset += (insetTarget - inset) * 0.12;             // glide when the panel opens/closes
    ctx.clearRect(0, 0, W, H);

    // dust
    for (const d of dust) {
      const a = (0.25 + 0.35 * Math.sin(T * d.z + d.p)) * d.z;
      ctx.fillStyle = `rgba(236,231,218,${a})`;
      ctx.fillRect(d.x * W - px * 30 * d.z, d.y * H - py * 30 * d.z, d.z * 1.6, d.z * 1.6);
    }

    // shooting stars
    if (!reduced && T > nextMeteor) {
      nextMeteor = T + 6 + Math.random() * 9;
      meteors.push({ x: Math.random() * W * 0.8, y: Math.random() * H * 0.35, vx: 520 + Math.random() * 240, vy: 220 + Math.random() * 120, life: 0 });
    }
    meteors = meteors.filter((m) => (m.life += dt) < 0.9);
    for (const m of meteors) {
      const x = m.x + m.vx * m.life, y = m.y + m.vy * m.life, a = 1 - m.life / 0.9;
      const g = ctx.createLinearGradient(x, y, x - m.vx * 0.12, y - m.vy * 0.12);
      g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = g; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - m.vx * 0.12, y - m.vy * 0.12); ctx.stroke();
    }

    // constellation lines
    ctx.lineWidth = 1;
    for (const [a, b] of edges) {
      const [x1, y1] = pos(a), [x2, y2] = pos(b);
      ctx.strokeStyle = a.color + '1c';
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }

    // stars
    for (const s of stars) {
      const age = s.born ? Math.min((now - s.born) / 900, 1) : 1;
      const grow = age >= 1 ? 1 : Math.max(easeOutBack(age), 0);
      const [x, y] = pos(s);
      const twinkle = reduced ? 1 : 1 + 0.15 * Math.sin(T * 2 + s.phase);
      const r = s.size * twinkle * grow * (s === hover ? 1.7 : 1);
      if (r <= 0) continue;
      ctx.globalAlpha = s === hover || s.w.word === focusWord ? 1 : 0.88;  // resting stars sit back a little
      ctx.drawImage(sprite(s.color), x - r * 6, y - r * 6, r * 12, r * 12);
      ctx.fillStyle = s.color;                                              // core takes the star's colour, so the hue reads
      ctx.beginPath(); ctx.arc(x, y, r * 0.65, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }

    // ring around the word currently shown in the card
    const focused = focusWord && stars.find((s) => s.w.word === focusWord);
    if (focused) {
      const [x, y] = pos(focused);
      ctx.strokeStyle = focused.color + 'cc'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, y, 15 + 2.5 * Math.sin(T * 3), 0, Math.PI * 2); ctx.stroke();
    }

    // "new word" shockwave
    flares = flares.filter((f) => (f.t += dt * 0.75) < 1);
    for (const f of flares) {
      const s = stars.find((st) => st.w.word === f.word);
      if (!s) continue;
      const [x, y] = pos(s);
      ctx.strokeStyle = f.color + Math.floor((1 - f.t) * 255).toString(16).padStart(2, '0');
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, f.t * 180, 0, Math.PI * 2); ctx.stroke();
    }
  }

  function loop(now) {
    if (!document.hidden) drawFrame(now);              // don't burn battery in a background tab
    requestAnimationFrame(loop);
  }

  resize();
  requestAnimationFrame(loop);

  return {
    /** Call whenever the word list changed. New words (after first load) grow in. */
    refresh() {
      const words = getWords();
      const current = new Set(words.map((w) => w.word));
      if (ready) for (const w of current) if (!known.has(w)) born.set(w, performance.now());
      for (const w of [...born.keys()]) if (!current.has(w)) born.delete(w);
      known = current; ready = true;
      layout();
    },
    setInset(px_) { insetTarget = px_; },
    setFocus(word) { focusWord = word; },
    flare(word) {
      const s = stars.find((st) => st.w.word === word);
      if (s) setTimeout(() => flares.push({ word, color: s.color, t: 0 }), 350);   // let the star grow in first
    },
  };
}
