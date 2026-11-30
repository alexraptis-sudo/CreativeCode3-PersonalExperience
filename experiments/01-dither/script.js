// 01 · DITHER
// The webcam is shrunk down to a tiny image (one pixel per grid cell),
// then every pixel is redrawn as a square or dot whose size and colour
// depend on its brightness.
//
// What to test: which style feels like "overthinking", and how it feels
// when the resolution changes. Later, the breath model replaces the mouse.

// ===================== helpers: ui =====================
// Small helpers: info panel, FPS meter,
// error notice and "cover" fitting (like CSS object-fit: cover).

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

function showNotice(message, actionLabel, onAction) {
  const el = document.getElementById('notice');
  el.innerHTML = '<p></p>';
  el.firstChild.textContent = message;
  if (actionLabel) {
    const button = document.createElement('button');
    button.textContent = actionLabel;
    button.addEventListener('click', onAction);
    el.append(button);
  }
  el.classList.add('show');
}

function hideNotice() {
  document.getElementById('notice').classList.remove('show');
}

function coverFit(srcW, srcH, dstW, dstH) {
  const s = Math.max(dstW / srcW, dstH / srcH);
  return { s, w: srcW * s, h: srcH * s, x: (dstW - srcW * s) / 2, y: (dstH - srcH * s) / 2 };
}

// ===================== helpers: camera =====================
// Starts the webcam and turns every way it can fail into a clear error code.
// This doubles as research for the "technical limitations" deliverable.

class CameraError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const messages = {
  insecure: 'The camera only works on https:// or localhost.',
  unsupported: 'This browser does not support camera access.',
  denied: 'Camera access was blocked. Allow it via the camera icon in the address bar.',
  'no-camera': 'No camera was found on this device.',
  'in-use': 'The camera is already being used by another app or tab.',
  ended: 'The camera stopped (unplugged or turned off).',
  unknown: 'The camera could not be started.',
};

function cameraMessage(err) {
  return messages[err?.code] ?? messages.unknown;
}

async function startCamera(video, { width = 640, height = 480, onEnded } = {}) {
  if (!window.isSecureContext) throw new CameraError('insecure', messages.insecure);
  if (!navigator.mediaDevices?.getUserMedia) throw new CameraError('unsupported', messages.unsupported);

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: width }, height: { ideal: height }, facingMode: 'user' },
      audio: false,
    });
  } catch (e) {
    const code =
      e.name === 'NotAllowedError' || e.name === 'SecurityError' ? 'denied'
      : e.name === 'NotFoundError' || e.name === 'OverconstrainedError' ? 'no-camera'
      : e.name === 'NotReadableError' ? 'in-use'
      : 'unknown';
    throw new CameraError(code, messages[code]);
  }

  // Detect the camera disappearing mid-session
  const [track] = stream.getVideoTracks();
  track?.addEventListener('ended', () => onEnded?.(new CameraError('ended', messages.ended)));

  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  await video.play();
  if (!video.videoWidth) {
    await new Promise((resolve) => video.addEventListener('loadedmetadata', resolve, { once: true }));
  }
  // ml5 / TensorFlow read the width and height *attributes* of the video.
  // Without p5's createCapture() these are 0, which can silently break detection.
  video.width = video.videoWidth;
  video.height = video.videoHeight;
  return stream;
}

// ===================== demo =====================


const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');
const video = document.getElementById('video');

// The small "sample" canvas: 1 pixel = 1 cell on screen
const sample = document.createElement('canvas');
const sctx = sample.getContext('2d', { willReadFrequently: true });
sctx.imageSmoothingQuality = 'high';

// Snapshot used when the image is frozen
const frozen = document.createElement('canvas');

// ---------- settings ----------

const MIN_CELL = 6;
const MAX_CELL = 48;

const PALETTES = [
  // dark background, like reference 1
  { name: 'ember', bg: '#0c0c10', ink: ['#3a3a46', '#2440ff', '#ff2a1f', '#ffc94a', '#f4f1e8'] },
  // paper background, like references 2 and 3
  { name: 'ink', bg: '#e4e3de', ink: ['#b9c9df', '#7fa0cc', '#0a3fd6', '#0a3fd6', '#08257f'] },
  { name: 'mono', bg: '#0b0b0b', ink: ['#2a2a2a', '#5c5c5c', '#9a9a9a', '#d0d0d0', '#ffffff'] },
];
const MODE_PALETTE = { squares: 0, dots: 1, blocks: 1 };

// 4×4 Bayer matrix: a fixed pattern of thresholds that creates the classic
// ordered-dither texture instead of hard edges
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

// All changing values live in one object, so GSAP can animate any of them
const state = {
  mode: 'squares',
  cellSize: 14,
  paletteIndex: 0,
  dither: true,
  invert: false,
  frozen: false,
  source: 'starting…',
};

// ---------- input ----------

// quickTo = a reusable tween: every call smoothly retargets cellSize
const cellTo = gsap.quickTo(state, 'cellSize', { duration: 0.8, ease: 'power3.out' });

window.addEventListener('pointermove', (e) => {
  const t = e.clientX / window.innerWidth;
  cellTo(MIN_CELL + (MAX_CELL - MIN_CELL) * t * t); // squared: more control at the fine end
});

window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if (key === '1') setMode('squares');
  if (key === '2') setMode('dots');
  if (key === '3') setMode('blocks');
  if (key === 'p') state.paletteIndex = (state.paletteIndex + 1) % PALETTES.length;
  if (key === 'd') state.dither = !state.dither;
  if (key === 'i') state.invert = !state.invert;
  if (key === 'f') toggleFreeze();
  if (key === 'c') initCamera();
});

function setMode(mode) {
  if (mode === state.mode) return;
  state.mode = mode;
  state.paletteIndex = MODE_PALETTE[mode];
  // Small "shatter and resolve" transition
  const target = state.cellSize;
  gsap.killTweensOf(state, 'cellSize');
  gsap.fromTo(state, { cellSize: MAX_CELL }, { cellSize: target, duration: 1.2, ease: 'expo.out' });
}

function toggleFreeze() {
  if (!state.frozen && video.videoWidth) {
    frozen.width = video.videoWidth;
    frozen.height = video.videoHeight;
    frozen.getContext('2d').drawImage(video, 0, 0);
  }
  state.frozen = !state.frozen;
}

// ---------- camera ----------

async function initCamera() {
  hideNotice();
  try {
    await startCamera(video, { onEnded: useFallback });
    state.source = 'camera';
  } catch (err) {
    useFallback(err);
  }
}

function useFallback(err) {
  state.source = 'generated';
  showNotice(`${cameraMessage(err)} Showing a generated image instead.`, 'Try camera again', initCamera);
}

// Moving blobs, used when there is no camera
function drawFallback(cols, rows, t) {
  sctx.fillStyle = '#000';
  sctx.fillRect(0, 0, cols, rows);
  for (let i = 0; i < 4; i++) {
    const x = cols * (0.5 + 0.35 * Math.sin(t * (0.3 + i * 0.13) + i * 2));
    const y = rows * (0.5 + 0.35 * Math.cos(t * (0.25 + i * 0.11) + i));
    const r = Math.max(cols, rows) * (0.18 + 0.08 * Math.sin(t + i));
    const g = sctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    sctx.fillStyle = g;
    sctx.fillRect(0, 0, cols, rows);
  }
}

// ---------- canvas size ----------

let W = 0;
let H = 0;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

// ---------- sampling ----------

let lum = new Float32Array(0);
const levels = { lo: 0, hi: 1 }; // smoothed over time to avoid flicker

function readLuminance(cols, rows, t) {
  if (sample.width !== cols || sample.height !== rows) {
    sample.width = cols;
    sample.height = rows;
    sctx.imageSmoothingQuality = 'high';
  }

  const src = state.frozen ? frozen : video;
  const hasImage = state.source === 'camera' && (state.frozen || video.readyState >= 2);

  if (hasImage) {
    // Draw the webcam mirrored, cropped to fill the grid
    const fit = coverFit(src.width || video.videoWidth, src.height || video.videoHeight, cols, rows);
    sctx.save();
    sctx.translate(cols, 0);
    sctx.scale(-1, 1);
    sctx.drawImage(src, fit.x, fit.y, fit.w, fit.h);
    sctx.restore();
  } else {
    drawFallback(cols, rows, t);
  }

  const data = sctx.getImageData(0, 0, cols, rows).data;
  if (lum.length !== cols * rows) lum = new Float32Array(cols * rows);

  // Brightness per cell + the darkest/brightest value in this frame
  let lo = 1;
  let hi = 0;
  for (let i = 0, p = 0; i < lum.length; i++, p += 4) {
    const l = (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) / 255;
    lum[i] = l;
    if (l < lo) lo = l;
    if (l > hi) hi = l;
  }

  // Auto-levels: stretch the range so dark rooms still give a full image.
  // (A small fix for a technical limitation: bad lighting.)
  levels.lo += (lo - levels.lo) * 0.1;
  levels.hi += (hi - levels.hi) * 0.1;
  const range = Math.max(0.15, levels.hi - levels.lo);
  for (let i = 0; i < lum.length; i++) {
    let l = Math.min(1, Math.max(0, (lum[i] - levels.lo) / range));
    l = l * l * (3 - 2 * l); // smoothstep for more contrast
    lum[i] = state.invert ? 1 - l : l;
  }
}

function threshold(x, y) {
  return state.dither ? BAYER4[(y & 3) * 4 + (x & 3)] : 0.5;
}

// Deterministic "random" per cell, so shapes don't flicker
function hash(x, y, s) {
  return (((x * 73856093) ^ (y * 19349663) ^ (s * 83492791)) >>> 0) % 1000 / 1000;
}

// ---------- style 1: squares (reference 1) ----------

function drawSquares(cols, rows, cell, pal) {
  const fills = pal.ink.map(() => new Path2D());
  const strokes = pal.ink.map(() => new Path2D());

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const l = lum[y * cols + x];
      if (l < 0.08) continue;
      const th = threshold(x, y);
      const idx = Math.max(0, Math.min(pal.ink.length - 1, Math.round(l * (pal.ink.length - 1) + (th - 0.5))));

      const s = idx === 0 ? cell * 0.35 : cell * (0.55 + 0.4 * l);
      const px = x * cell + (cell - s) / 2;
      const py = y * cell + (cell - s) / 2;
      // Darkest cells and some "dithered" cells become outlines
      const outline = idx === 0 || (th > 0.8 && idx < pal.ink.length - 1);
      (outline ? strokes : fills)[idx].rect(px, py, s, s);
    }
  }

  ctx.lineWidth = Math.max(1, cell * 0.1);
  pal.ink.forEach((color, i) => {
    ctx.fillStyle = color;
    ctx.fill(fills[i]);
    ctx.strokeStyle = color;
    ctx.stroke(strokes[i]);
  });
}

// ---------- style 2: dot grid, two layers (reference 2) ----------

function drawDots(cols, rows, cell, pal) {
  const soft = new Path2D();
  const strong = new Path2D();
  const grid = new Path2D();
  const r = cell * 0.42;
  const gr = Math.max(0.8, cell * 0.11);

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const l = lum[y * cols + x];
      const cx = x * cell + cell / 2;
      const cy = y * cell + cell / 2;
      if (l > 0.35) soft.rect(x * cell, y * cell, cell, cell);
      if (l + (threshold(x, y) - 0.5) * 0.5 > 0.62) {
        strong.moveTo(cx + r, cy);
        strong.arc(cx, cy, r, 0, Math.PI * 2);
      }
      grid.moveTo(cx + gr, cy);
      grid.arc(cx, cy, gr, 0, Math.PI * 2);
    }
  }

  ctx.fillStyle = pal.ink[0];
  ctx.fill(soft);
  ctx.fillStyle = pal.ink[2];
  ctx.fill(strong);
  ctx.fillStyle = pal.bg === '#e4e3de' ? 'rgba(20,20,20,0.75)' : 'rgba(255,255,255,0.35)';
  ctx.fill(grid); // the grid texture sits on top of everything
}

// ---------- style 3: mixed-size blocks (reference 3) ----------
// A quadtree: areas that are fully "on" become one big block,
// detailed areas split into smaller cells. Calm areas = chunky.

let sat = new Int32Array(0); // summed-area table: counts "on" cells in any rectangle instantly

function drawBlocks(cols, rows, cell, pal) {
  const w = cols + 1;
  if (sat.length !== w * (rows + 1)) sat = new Int32Array(w * (rows + 1));
  for (let y = 0; y < rows; y++) {
    let rowSum = 0;
    for (let x = 0; x < cols; x++) {
      const on = lum[y * cols + x] + (threshold(x, y) - 0.5) * 0.6 > 0.5 ? 1 : 0;
      rowSum += on;
      sat[(y + 1) * w + x + 1] = sat[y * w + x + 1] + rowSum;
    }
  }
  const count = (x0, y0, x1, y1) => sat[y1 * w + x1] - sat[y0 * w + x1] - sat[y1 * w + x0] + sat[y0 * w + x0];

  const blocks = new Path2D();
  const holes = new Path2D();
  const BLOCK = 8;

  function node(x, y, size) {
    const x1 = Math.min(cols, x + size);
    const y1 = Math.min(rows, y + size);
    if (x >= cols || y >= rows) return;
    const on = count(x, y, x1, y1);
    const total = (x1 - x) * (y1 - y);
    if (on === 0) return;

    const h = hash(x, y, size);
    if (size === 1) {
      const s = cell * 0.86;
      if (h < 0.15) {
        blocks.moveTo(x * cell + cell / 2 + s / 2, y * cell + cell / 2);
        blocks.arc(x * cell + cell / 2, y * cell + cell / 2, s / 2, 0, Math.PI * 2);
      } else {
        blocks.rect(x * cell + (cell - s) / 2, y * cell + (cell - s) / 2, s, s);
      }
      return;
    }
    if (on === total || (on / total > 0.85 && size <= 4)) {
      const gap = cell * 0.12;
      blocks.rect(x * cell + gap / 2, y * cell + gap / 2, (x1 - x) * cell - gap, (y1 - y) * cell - gap);
      if (h < 0.35 && size >= 2) {
        // occasional hole, like the white dots in reference 3
        const hx = x * cell + (Math.floor(h * 10) % size + 0.5) * cell;
        const hy = y * cell + (Math.floor(h * 100) % size + 0.5) * cell;
        holes.moveTo(hx + cell * 0.3, hy);
        holes.arc(hx, hy, cell * 0.3, 0, Math.PI * 2);
      }
      return;
    }
    const half = size / 2;
    node(x, y, half);
    node(x + half, y, half);
    node(x, y + half, half);
    node(x + half, y + half, half);
  }

  for (let y = 0; y < rows; y += BLOCK) {
    for (let x = 0; x < cols; x += BLOCK) node(x, y, BLOCK);
  }

  ctx.fillStyle = pal.ink[2];
  ctx.fill(blocks);
  ctx.fillStyle = pal.bg;
  ctx.fill(holes);
}

// ---------- loop ----------

const hud = createHud(
  document.getElementById('hud'),
  '01 · Dither',
  `<kbd>1</kbd> squares <kbd>2</kbd> dots <kbd>3</kbd> blocks<br>
   mouse ← → resolution<br>
   <kbd>P</kbd> palette <kbd>D</kbd> dither <kbd>I</kbd> invert<br>
   <kbd>F</kbd> freeze <kbd>C</kbd> retry camera <kbd>Tab</kbd> hide`
);
const fps = new Fps();

function render() {
  const cell = Math.max(MIN_CELL, state.cellSize);
  const cols = Math.ceil(W / cell);
  const rows = Math.ceil(H / cell);
  const pal = PALETTES[state.paletteIndex];

  readLuminance(cols, rows, performance.now() / 1000);

  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, W, H);
  if (state.mode === 'squares') drawSquares(cols, rows, cell, pal);
  if (state.mode === 'dots') drawDots(cols, rows, cell, pal);
  if (state.mode === 'blocks') drawBlocks(cols, rows, cell, pal);

  hud.set('style', state.mode);
  hud.set('cell size', `${cell.toFixed(1)}px`);
  hud.set('cells', `${cols}×${rows} = ${cols * rows}`);
  hud.set('palette', pal.name);
  hud.set('dither', state.dither ? 'on' : 'off');
  hud.set('source', state.frozen ? `${state.source} (frozen)` : state.source);
  hud.set('fps', fps.tick());
}

gsap.ticker.add(render);
initCamera();
