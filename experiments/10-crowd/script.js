// 10 · NOISE PATTERN (for the fold / start of the experience)
// A slow, abstract halftone noise, in the site's palette: black dots as the main colour,
// grey as the secondary, red as a sparse accent. No figures are drawn: the noise is just
// stretched a little vertically, so now and then a shape reads like a person by accident.
// The middle stays calmer, so a title can sit on top. Light or dark.
//
// How it works: domain-warped noise (noise sampled through another noise, so it flows
// and curls) gives a field on a coarse grid. Dots are drawn where the field beats a
// Bayer threshold: bigger and black where it's dense, small and grey where it's thin.
// A second, sparse noise decides where red shows up. Mid-tones get diagonal hatching.
// The cursor gently pushes the pattern aside.
//
// Kept light: the noise is computed on a coarse grid and only every other frame; the
// field on screen eases toward it, and the dot pattern itself is fixed, so it changes
// smoothly instead of flickering. All dots are drawn in 4 fills (one per colour).
//
//   L = light / dark   R = new pattern   P = panel
//
// Everything that shapes the look is in DEFAULTS and in the panel.

// ---------- small helpers (HUD, fps, error catcher) ----------

function createHud(root, title, keysHtml) {
  root.innerHTML = `<h1>${title}</h1><div class="rows"></div><div class="keys">${keysHtml}</div>`;
  const rows = root.querySelector('.rows');
  const map = new Map();
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      root.classList.toggle('collapsed');
    }
  });
  return {
    set(label, value) {
      let el = map.get(label);
      if (!el) {
        el = document.createElement('div');
        el.className = 'row';
        el.innerHTML = '<span></span><span></span>';
        el.firstChild.textContent = label;
        rows.append(el);
        map.set(label, el);
      }
      const text = String(value);
      if (el.lastChild.textContent !== text) el.lastChild.textContent = text;
    },
  };
}

class Fps {
  constructor() {
    this.frames = 0;
    this.last = performance.now();
    this.value = 0;
  }
  tick() {
    this.frames++;
    const now = performance.now();
    if (now - this.last >= 500) {
      this.value = Math.round((this.frames * 1000) / (now - this.last));
      this.frames = 0;
      this.last = now;
    }
    return this.value;
  }
}

function errorCatcher() {
  const api = { last: '' };
  const report = (err) => {
    api.last = String(err?.message ?? err).slice(0, 60);
    console.error('[error]', err);
  };
  api.report = report;
  window.addEventListener('error', (e) => report(e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => report(e.reason));
  return api;
}

// ===================== demo =====================

const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');
const errors = errorCatcher();

// ---------- settings ----------

const DEFAULTS = {
  look: 'light', // light | dark
  cell: 6, // px per dot
  scale: 0.0042, // size of the noise (smaller = bigger shapes)
  stretch: 2.2, // vertical stretch: tall shapes, now and then like a person
  density: 0.56, // how much of the screen is covered
  warp: 1.2, // how much the noise curls into itself
  speed: 0.04, // how fast it flows
  accent: 0.35, // how much red shows up
  hatch: 0.6, // diagonal hatching in the mid-tones
  clearMiddle: 0.45, // calmer middle for a title (0 = no)
  cursor: 0.5, // how much the cursor pushes the pattern aside
  fadeIn: 2.5, // seconds to fade in
};

const PANEL = [
  { group: 'look' },
  { key: 'look', label: 'background', options: ['light', 'dark'] },
  { key: 'cell', label: 'dot spacing', min: 3, max: 14, step: 1, rebuild: true },
  { key: 'accent', label: 'red accent', min: 0, max: 1, step: 0.01 },
  { key: 'hatch', label: 'diagonal hatching', min: 0, max: 1, step: 0.01 },
  { group: 'noise' },
  { key: 'scale', label: 'scale', min: 0.0015, max: 0.012, step: 0.0001 },
  { key: 'stretch', label: 'vertical stretch', min: 1, max: 4, step: 0.05 },
  { key: 'density', label: 'density', min: 0.1, max: 0.95, step: 0.01 },
  { key: 'warp', label: 'curl', min: 0, max: 3, step: 0.05 },
  { key: 'speed', label: 'speed', min: 0, max: 0.3, step: 0.005 },
  { group: 'fold' },
  { key: 'clearMiddle', label: 'calm middle', min: 0, max: 1, step: 0.01 },
  { key: 'cursor', label: 'cursor push', min: 0, max: 1.5, step: 0.05 },
  { key: 'fadeIn', label: 'fade in (s)', min: 0.2, max: 6, step: 0.1 },
];

const STORAGE_KEY = 'noise-pattern-v4';
const params = { ...DEFAULTS };
try {
  Object.assign(params, JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'));
} catch {
  // no storage: defaults
}
function saveParams() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(params));
  } catch {
    // fine
  }
}

// the site palette: [background, main, secondary (2 greys), accent]
const LOOKS = {
  light: { bg: '#f4f3ef', main: '#0b0b0d', greys: ['#b9b7b1', '#77756f'], accent: '#ff2a1f' },
  dark: { bg: '#0b0b0d', main: '#e6e4dd', greys: ['#3a3936', '#77756f'], accent: '#ff2a1f' },
};

// ---------- noise ----------

let seed = Math.random() * 1000;
function hash(x, y) {
  let h = (x * 374761393 + y * 668265263 + Math.floor(seed) * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function noise(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, y) => noise(x, y) * 0.55 + noise(x * 2.03 + 5.2, y * 2.03 + 1.3) * 0.3 + noise(x * 4.1 + 9.7, y * 4.1 + 3.1) * 0.15;
const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

// ---------- canvas ----------

let W = 0;
let H = 0;
let cols = 0;
let rows = 0;
const G = 2; // the field is computed on a coarse grid (2×2 dots share one value)
let gc = 0;
let gr = 0;
let field = null;
let target = null;
let frame = 0;
let red = null;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  rebuild();
}
function rebuild() {
  cols = Math.ceil(W / params.cell);
  rows = Math.ceil(H / params.cell);
  gc = Math.ceil(cols / G) + 1;
  gr = Math.ceil(rows / G) + 1;
  field = new Float32Array(gc * gr);
  target = new Float32Array(gc * gr);
  red = new Uint8Array(gc * gr);
}
window.addEventListener('resize', resize);

function reset() {
  seed = Math.random() * 1000;
}

// ---------- cursor: pushes the pattern aside, then it flows back ----------

const mouse = { x: -1e4, y: -1e4, sx: -1e4, sy: -1e4, power: 0 };
window.addEventListener('pointermove', (e) => {
  mouse.x = e.clientX;
  mouse.y = e.clientY;
  mouse.power = 1;
});
document.addEventListener('pointerleave', () => (mouse.power = 0));

// ---------- draw ----------

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const scene = { amount: 0 };

function render(time, deltaMs) {
  const dt = Math.min(0.05, deltaMs / 1000);
  const t = time * params.speed;
  const look = LOOKS[params.look];
  const s = params.cell;
  const gs = s * G;
  const sc = params.scale;
  const sy = sc / params.stretch;

  // the cursor follows smoothly, and its push fades when it stops moving
  mouse.sx += (mouse.x - mouse.sx) * Math.min(1, dt * 6);
  mouse.sy += (mouse.y - mouse.sy) * Math.min(1, dt * 6);
  const pushR = Math.min(W, H) * 0.22;

  // 1. the field: domain-warped noise. Recomputed every other frame (half the work);
  //    the field on screen eases toward it every frame, so it stays smooth.
  const thr = 1 - params.density;
  frame++;
  if (frame % 2 === 0) for (let r = 0; r < gr; r++) {
    for (let c = 0; c < gc; c++) {
      let x = c * gs;
      let y = r * gs;
      // pushed aside by the cursor
      if (params.cursor > 0) {
        const dx = x - mouse.sx;
        const dy = y - mouse.sy;
        const d = Math.hypot(dx, dy);
        if (d < pushR && d > 0.01) {
          const f = smooth(1 - d / pushR) * params.cursor * 90;
          x -= (dx / d) * f;
          y -= (dy / d) * f;
        }
      }
      const px = x * sc;
      const py = y * sy;
      // warp: sample the noise through another noise, so it curls and flows
      const qx = fbm(px + t, py - t * 0.7);
      const qy = fbm(px + 5.2 - t * 0.6, py + 1.3 + t * 0.4);
      let v = fbm(px + params.warp * qx * 2, py + params.warp * qy * 2); // moves only through the warp: no uniform slide
      v = smooth((v - thr) / 0.22);
      // finer grain inside the shapes, so they're not flat
      v *= 0.84 + 0.16 * noise(x * 0.045 + t * 0.6, y * 0.06 + t * 0.4);
      // calmer middle (for a title)
      if (params.clearMiddle > 0) {
        const ex = (c * gs / W - 0.5) / 0.32;
        const ey = (r * gs / H - 0.5) / 0.26;
        v *= 1 - params.clearMiddle * (1 - smooth(Math.hypot(ex, ey) - 0.3));
      }
      const i = r * gc + c;
      target[i] = v * scene.amount;
      // red: a sparse second noise, only inside the pattern
      red[i] = params.accent > 0 && v > 0.3 && noise(x * 0.03 + 40 + t * 0.8, y * 0.03 + t * 0.5) > 1 - params.accent * 0.24 ? 1 : 0; // small, scattered clusters
    }
  }

  const ease = Math.min(1, dt * 5);
  for (let i = 0; i < field.length; i++) field[i] += (target[i] - field[i]) * ease;

  // 2. dots: bigger and black where dense, small and grey where thin
  ctx.fillStyle = look.bg;
  ctx.fillRect(0, 0, W, H);
  const pMain = new Path2D();
  const pGrey = [new Path2D(), new Path2D()];
  const pRed = new Path2D();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = Math.floor(r / G) * gc + Math.floor(c / G);
      const v = field[i];
      if (v < 0.03) continue;
      const th = BAYER[(r % 4) * 4 + (c % 4)]; // fixed pattern: dots only change as the field moves
      if (v < th * 0.9) continue;
      if (v > 0.2 && v < 0.6 && (c + r) % 3 === 0 && th < params.hatch) continue; // diagonal hatching
      const size = s * (0.28 + Math.min(1, v) * 0.42);
      const x = c * s + (s - size) / 2;
      const y = r * s + (s - size) / 2;
      if (red[i] && v > 0.45) pRed.rect(x, y, size, size);
      else if (v > 0.62) pMain.rect(x, y, size, size);
      else pGrey[v > 0.35 ? 1 : 0].rect(x, y, size, size);
    }
  }
  ctx.fillStyle = look.greys[0];
  ctx.fill(pGrey[0]);
  ctx.fillStyle = look.greys[1];
  ctx.fill(pGrey[1]);
  ctx.fillStyle = look.main;
  ctx.fill(pMain);
  ctx.fillStyle = look.accent;
  ctx.fill(pRed);

  updateHud();
}

// ---------- tweak panel ----------

const panel = document.getElementById('panel');
function buildPanel() {
  panel.innerHTML = '';
  for (const item of PANEL) {
    if (item.group) {
      const h = document.createElement('h2');
      h.textContent = item.group;
      panel.append(h);
      continue;
    }
    const label = document.createElement('label');
    const name = document.createElement('span');
    name.textContent = item.label;
    const value = document.createElement('span');
    label.append(name, value);
    let input;
    if (item.options) {
      input = document.createElement('select');
      item.options.forEach((o) => input.append(new Option(o, o)));
      input.value = params[item.key];
    } else if (item.color) {
      input = document.createElement('input');
      input.type = 'color';
      input.value = params[item.key];
    } else if (item.toggle) {
      input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = !!params[item.key];
    } else {
      input = document.createElement('input');
      input.type = 'range';
      Object.assign(input, { min: item.min, max: item.max, step: item.step });
      input.value = params[item.key];
    }
    const show = () => (value.textContent = item.toggle ? '' : item.color || item.options ? '' : (+params[item.key]).toFixed(item.step < 1 ? 2 : 0));
    show();
    input.addEventListener('input', () => {
      params[item.key] = item.toggle ? input.checked : item.color || item.options ? input.value : +input.value;
      show();
      if (item.rebuild) rebuild();
      saveParams();
    });
    if (item.toggle) label.prepend(input);
    label.append(input);
    panel.append(label);
  }
  const buttons = document.createElement('div');
  buttons.className = 'buttons';
  const mk = (text, fn) => {
    const b = document.createElement('button');
    b.textContent = text;
    b.addEventListener('click', fn);
    buttons.append(b);
  };
  mk('new pattern', reset);
  mk('copy settings', async () => {
    const text = JSON.stringify(params, null, 2);
    console.log('[10] settings', text);
    try {
      await navigator.clipboard.writeText(text);
      showNotice('Settings copied. Paste them into DEFAULTS in script.js to make them permanent.');
      setTimeout(hideNotice, 3500);
    } catch {
      showNotice('Could not copy. The settings are printed in the console instead.');
      setTimeout(hideNotice, 3500);
    }
  });
  mk('defaults', () => {
    Object.assign(params, DEFAULTS);
    saveParams();
    rebuild();
    buildPanel();
  });
  panel.append(buttons);
}
buildPanel();

// ---------- keys + hud ----------

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  const key = e.key.toLowerCase();
  if (key === 'l') {
    params.look = params.look === 'light' ? 'dark' : 'light';
    saveParams();
    buildPanel();
  }
  if (key === 'r') reset();
  if (key === 'p') panel.classList.toggle('hidden');
});

const hud = createHud(
  document.getElementById('hud'),
  '10 · Noise pattern',
  `<kbd>L</kbd> light / dark <kbd>R</kbd> new pattern<br>
   <kbd>P</kbd> panel <kbd>Tab</kbd> hide`
);
const fps = new Fps();
function updateHud() {
  hud.set('look', params.look);
  hud.set('dots', `${cols}×${rows}`);
  hud.set('error', errors.last || 'none');
  hud.set('fps', fps.tick());
}

resize();
buildPanel();
gsap.ticker.add(render);
gsap.to(scene, { amount: 1, duration: params.fadeIn, ease: 'sine.inOut', delay: 0.2 });
