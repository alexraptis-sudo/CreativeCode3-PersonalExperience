// 11 · IT BUILDS SLOW
// The noise only creeps in while you're NOT looking. faceMesh works as a simple eye
// tracker: it checks where your irises sit between the corners of your eyes, and which
// way your head is turned. Look at the screen and everything freezes. Look away and it
// grows, so every time you come back, more of the screen has been taken. The lines of
// the story appear as it grows. You never actually see it happen.
//
// "Looking" = a face is found, eyes are open, the head isn't turned too far and the
// irises aren't too far to one side (all compared to your own "looking at the screen",
// measured with C). Mouse fallback: it only grows while the mouse sits still.
//
//   F = faceMesh   M = mouse   C = calibrate (look at the screen centre and press)
//   R = start over   P = panel   V = camera + eye debug
//
// Everything that shapes the look and feel is in DEFAULTS and in the panel.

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

// ===================== helpers: pose =====================
// bodyPose (MoveNet) helper.
// Loads the model with a timeout, counts detections per second,
// maps camera coordinates to the (mirrored, cover-fitted) screen,
// and catches errors so they can be shown in the testing panel.


// MoveNet keypoint indices
function loadFaceMesh({ timeout = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof window.ml5 === 'undefined') {
      reject(new Error('ml5 did not load (offline, or the CDN is blocked).'));
      return;
    }
    const started = performance.now();
    let settled = false;
    const timer = setTimeout(() => fail(new Error(`Model took longer than ${timeout / 1000}s to load.`)), timeout);
    // Without p5.js, ml5.faceMesh() returns a Promise; the model also arrives in the callback.
    function done(model) {
      if (settled) return;
      if (typeof model?.detectStart !== 'function') {
        fail(new Error('faceMesh loaded, but no usable model was returned.'));
        return;
      }
      settled = true;
      clearTimeout(timer);
      const ms = Math.round(performance.now() - started);
      console.log(`[face] faceMesh ready in ${ms} ms`);
      resolve({ model, loadTime: ms });
    }
    function fail(err) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      console.error('[face] faceMesh failed', err);
      reject(err);
    }
    try {
      // refineLandmarks adds the irises (points 468-477): that's what the eye tracking uses
      const result = ml5.faceMesh({ maxFaces: 1, refineLandmarks: true, flipped: false }, done);
      if (typeof result?.then === 'function') result.then(done, fail);
      else if (typeof result?.detectStart === 'function') result.ready?.then?.(() => done(result), fail);
    } catch (err) {
      fail(err);
    }
  });
}

// Counts how many results arrive per second
class RateCounter {
  constructor() {
    this.count = 0;
    this.value = 0;
    setInterval(() => {
      this.value = this.count;
      this.count = 0;
    }, 1000);
  }
  tick() {
    this.count++;
  }
}

// Mirrored mapping from video pixels to screen pixels (video fills the screen, object-fit: cover)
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

// Wraps a detection callback: logs the first result, catches errors
function safeCallback(handler, errors, label = 'pose') {
  let first = true;
  return (results) => {
    if (first) {
      first = false;
      console.log(`[${label}] first detection result`, results);
    }
    try {
      handler(results ?? []);
    } catch (err) {
      errors.report(err);
    }
  };
}


// ===================== demo =====================

const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');
const video = document.getElementById('video');
const debugCanvas = document.getElementById('eyes');
const dctx = debugCanvas.getContext('2d');
const errors = errorCatcher();
const rate = new RateCounter();

// ---------- settings ----------

const DEFAULTS = {
  growPerSecond: 0.07, // how fast it creeps while you look away (1 = full screen)
  awayAfter: 0.25, // seconds of looking away before it starts creeping
  gazeLimit: 0.16, // how far the irises can move off-centre and still count as looking
  turnLimit: 0.22, // how far the head can turn and still count as looking
  mouseIdle: 1.2, // mouse: seconds without moving before it creeps
  cell: 6, // px per dot
  density: 0.52,
  accent: 0.35, // red
  look: 'dark',
};

const PANEL = [
  { group: 'the creep' },
  { key: 'growPerSecond', label: 'grows per second away', min: 0.01, max: 0.3, step: 0.005 },
  { key: 'awayAfter', label: 'away after (s)', min: 0, max: 2, step: 0.05 },
  { group: 'eye tracking' },
  { key: 'gazeLimit', label: 'iris off-centre limit', min: 0.04, max: 0.4, step: 0.01 },
  { key: 'turnLimit', label: 'head turn limit', min: 0.05, max: 0.6, step: 0.01 },
  { key: 'mouseIdle', label: 'mouse idle (s)', min: 0.2, max: 4, step: 0.1 },
  { group: 'look' },
  { key: 'look', label: 'background', options: ['dark', 'light'] },
  { key: 'cell', label: 'dot spacing', min: 3, max: 14, step: 1, rebuild: true },
  { key: 'density', label: 'density', min: 0.2, max: 0.95, step: 0.01 },
  { key: 'accent', label: 'red accent', min: 0, max: 1, step: 0.01 },
];

const STORAGE_KEY = 'builds-slow-v2';
const params = { ...DEFAULTS };
try {
  Object.assign(params, JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'));
} catch {
  // no storage
}
function saveParams() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(params));
  } catch {
    // fine
  }
}

const LOOKS = {
  light: { bg: '#f4f3ef', fg: '#0b0b0d', main: '#0b0b0d', greys: ['#b9b7b1', '#77756f'], accent: '#ff2a1f' },
  dark: { bg: '#0b0b0d', fg: '#e6e4dd', main: '#a9a7a0', greys: ['#2e2d2b', '#5a5955'], accent: '#ff2a1f' },
};

// the story: lines appear as the noise grows (`at` = how far it has grown)
const LINES = [
  { at: 0, text: 'Social anxiety builds slow.' },
  { at: 0.04, text: 'For me, it crept in without me realising it was there.' },
  { at: 0.25, text: 'It was things like my weight and the way I looked that led to people not wanting me around.' },
  { at: 0.5, text: 'My style, my hobbies and my interests were targeted as well.' },
  { at: 0.75, text: 'People were bullying me heavily, just for who I was.' },
  { at: 0.95, text: 'So I had to be cautious about every little thing about me.' },
];

// ---------- state ----------

const state = {
  input: 'face',
  status: 'starting…',
  camera: false,
  loadTime: null,
  growth: 0, // 0 → 1: how much of the screen the noise has taken
  watching: true,
  awayFor: 0,
  clock: 0, // the noise's own time: only runs while you're not watching
};
const eye = {
  found: false,
  gazeX: 0, gazeY: 0, // iris position in the eye, -0.5..0.5 (0 = centre)
  turn: 0, // head turn, roughly -1..1
  open: 1,
  base: { gazeX: 0, gazeY: 0, turn: 0 }, // "looking at the screen", set with C
  lastSeen: 0,
  pts: null,
};
let lastMouseMove = 0;

// ---------- faceMesh: a simple eye tracker ----------

// landmark numbers (MediaPipe face mesh, with refineLandmarks)
const F = {
  rIris: 468, lIris: 473,
  rOuter: 33, rInner: 133, rTop: 159, rBottom: 145,
  lInner: 362, lOuter: 263, lTop: 386, lBottom: 374,
  nose: 1, faceLeft: 234, faceRight: 454,
};

function onFaces(faces) {
  rate.tick();
  const k = faces[0]?.keypoints;
  if (!k || k.length < 478) {
    eye.found = false;
    return;
  }
  const p = (i) => k[i];
  // where the iris sits between the eye corners (0.5 = middle), for both eyes
  const ratioX = (iris, a, b) => (p(iris).x - p(a).x) / (p(b).x - p(a).x || 1);
  const ratioY = (iris, top, bottom) => (p(iris).y - p(top).y) / (p(bottom).y - p(top).y || 1);
  const gx = (ratioX(F.rIris, F.rOuter, F.rInner) + ratioX(F.lIris, F.lInner, F.lOuter)) / 2 - 0.5;
  const gy = (ratioY(F.rIris, F.rTop, F.rBottom) + ratioY(F.lIris, F.lTop, F.lBottom)) / 2 - 0.5;
  // eyes open: lid distance compared to eye width
  const open =
    (Math.abs(p(F.rBottom).y - p(F.rTop).y) / Math.abs(p(F.rInner).x - p(F.rOuter).x || 1) +
      Math.abs(p(F.lBottom).y - p(F.lTop).y) / Math.abs(p(F.lOuter).x - p(F.lInner).x || 1)) / 2;
  // head turn: where the nose sits between the sides of the face (0 = straight)
  const turn = ((p(F.nose).x - p(F.faceLeft).x) / (p(F.faceRight).x - p(F.faceLeft).x || 1) - 0.5) * 2;
  const k1 = 0.35; // smoothing
  eye.gazeX += (gx - eye.gazeX) * k1;
  eye.gazeY += (gy - eye.gazeY) * k1;
  eye.turn += (turn - eye.turn) * k1;
  eye.open += (open - eye.open) * k1;
  eye.found = true;
  eye.lastSeen = performance.now();
  eye.pts = k;
}

function calibrate() {
  eye.base = { gazeX: eye.gazeX, gazeY: eye.gazeY, turn: eye.turn };
  saveCalibration();
  flash('calibrated: this is "looking at the screen"');
}
function saveCalibration() {
  try {
    localStorage.setItem(STORAGE_KEY + '-cal', JSON.stringify(eye.base));
  } catch {
    // fine
  }
}
try {
  Object.assign(eye.base, JSON.parse(localStorage.getItem(STORAGE_KEY + '-cal') || '{}'));
} catch {
  // fine
}

function isWatching(now) {
  if (state.input === 'mouse') return now - lastMouseMove < params.mouseIdle * 1000;
  if (!eye.found || now - eye.lastSeen > 400) return false; // no face: you looked away
  if (eye.open < 0.12) return false; // eyes closed
  if (Math.abs(eye.turn - eye.base.turn) > params.turnLimit) return false; // head turned away
  if (Math.abs(eye.gazeX - eye.base.gazeX) > params.gazeLimit) return false; // eyes to the side
  if (Math.abs(eye.gazeY - eye.base.gazeY) > params.gazeLimit * 1.4) return false; // eyes up / down
  return true;
}

// ---------- input ----------

let model = null;
async function setInput(kind) {
  model?.detectStop?.();
  hideNotice();
  state.input = kind;
  if (kind === 'mouse') {
    state.status = 'ready';
    lastMouseMove = performance.now();
    return;
  }
  try {
    if (!state.camera) {
      state.status = 'starting camera…';
      await startCamera(video, { onEnded: (err) => fallback(err.message) });
      state.camera = true;
    }
    if (!model) {
      state.status = 'loading faceMesh…';
      const loaded = await loadFaceMesh();
      model = loaded.model;
      state.loadTime = loaded.loadTime;
    }
    if (state.input !== kind) return;
    model.detectStart(video, safeCallback(onFaces, errors, 'face'));
    state.status = 'ready';
  } catch (err) {
    fallback(err.code ? cameraMessage(err) : err.message);
  }
}
function fallback(message) {
  state.input = 'mouse';
  state.status = 'fallback';
  lastMouseMove = performance.now();
  showNotice(`${message} Switched to mouse: it creeps while the mouse sits still.`, 'Try the camera again', () => setInput('face'));
}
window.addEventListener('pointermove', () => (lastMouseMove = performance.now()));

// ---------- the story lines ----------

const linesEl = document.getElementById('lines');
const lineEls = LINES.map((l) => {
  const p = document.createElement('p');
  p.textContent = l.text;
  linesEl.append(p);
  gsap.set(p, { opacity: 0, y: 10 });
  return p;
});
let shown = 0;
function updateLines() {
  while (shown < LINES.length && state.growth >= LINES[shown].at) {
    // a new line only appears while you're looking: you come back and it's there
    gsap.to(lineEls[shown], { opacity: 1, y: 0, duration: 1.4, ease: 'sine.out', delay: shown < 2 ? 0.6 + shown * 1.2 : 0 });
    // older lines dim (the text, not its background, so they stay readable over the noise)
    lineEls.slice(0, shown).forEach((el, i) => gsap.to(el, { color: i < shown - 2 ? '#4a4946' : '#8a8882', duration: 1.4 }));
    shown++;
  }
}

function reset() {
  state.growth = 0;
  state.clock = 0;
  shown = 0;
  gsap.killTweensOf(lineEls);
  gsap.set(lineEls, { opacity: 0, y: 10, color: '' });
}

function flash(text) {
  const el = document.getElementById('flash');
  el.textContent = text;
  gsap.fromTo(el, { opacity: 1 }, { opacity: 0, duration: 0.8, delay: 1.5 });
}

// ---------- the noise (same kind as demo 10, creeping in from the edges) ----------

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

let W = 0;
let H = 0;
let cols = 0;
let rows = 0;
const G = 2;
let gc = 0;
let gr = 0;
let field = null;
let target = null;
let red = null;
let frame = 0;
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

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

function render(time, deltaMs) {
  const dt = Math.min(0.05, deltaMs / 1000);
  const now = performance.now();

  // watching or not (with a short delay before "away" counts)
  const watchingNow = isWatching(now);
  state.awayFor = watchingNow ? 0 : state.awayFor + dt;
  state.watching = state.awayFor < params.awayAfter;
  if (!state.watching) {
    state.growth = Math.min(1, state.growth + params.growPerSecond * dt);
    state.clock += dt; // the noise only moves while you're away
  }
  if (state.watching) updateLines();

  const look = LOOKS[params.look];
  const s = params.cell;
  const gs = s * G;
  const t = state.clock * 0.05;
  const sc = 0.0045;
  const sy = sc / 1.8;
  const thr = 1 - params.density;
  const reach = 0.06 + state.growth * 0.94; // how far in from the edges it has come (1 = everywhere)

  frame++;
  if (frame % 2 === 0) {
    for (let r = 0; r < gr; r++) {
      for (let c = 0; c < gc; c++) {
        const x = c * gs;
        const y = r * gs;
        // creeping in from the edges, with a ragged front
        const edge = Math.min(x / W, 1 - x / W, y / H, 1 - y / H) * 2; // 0 at the edge, 1 in the middle
        const front = reach - edge + (fbm(x * 0.006 + 20, y * 0.006 + t) - 0.5) * 0.3;
        const mask = smooth(front / 0.12);
        let v = 0;
        if (mask > 0.01) {
          const px = x * sc;
          const py = y * sy;
          const qx = fbm(px + t, py - t * 0.7);
          const qy = fbm(px + 5.2 - t * 0.6, py + 1.3 + t * 0.4);
          v = smooth((fbm(px + qx * 2.4, py + qy * 2.4) - thr) / 0.22) * mask;
          // denser close to the front: it's thickest where it's just arrived
          v = Math.min(1, v + smooth(1 - Math.abs(front) / 0.15) * 0.25 * mask);
        }
        const i = r * gc + c;
        target[i] = v;
        red[i] = params.accent > 0 && v > 0.3 && noise(x * 0.03 + 40 + t * 0.8, y * 0.03 + t * 0.5) > 1 - params.accent * 0.24 ? 1 : 0;
      }
    }
  }
  const ease = Math.min(1, dt * 5);
  for (let i = 0; i < field.length; i++) field[i] += (target[i] - field[i]) * ease;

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
      const th = BAYER[(r % 4) * 4 + (c % 4)];
      if (v < th * 0.9) continue;
      if (v > 0.2 && v < 0.6 && (c + r) % 3 === 0 && th < 0.6) continue;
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
  document.body.style.setProperty('--fg', look.fg);
  document.body.style.setProperty('--bg', look.bg);

  if (!video.classList.contains('off')) drawEyeDebug();
  updateHud();
}

// ---------- eye debug (V): the camera with the eye points, and whether you count as looking ----------

function drawEyeDebug() {
  const w = (debugCanvas.width = 240);
  const h = (debugCanvas.height = 180);
  dctx.save();
  dctx.translate(w, 0);
  dctx.scale(-1, 1); // mirrored, like the preview
  dctx.drawImage(video, 0, 0, w, h);
  const k = eye.pts;
  if (k && eye.found) {
    const sx = w / (video.videoWidth || 640);
    const sy = h / (video.videoHeight || 480);
    dctx.fillStyle = '#ff2a1f';
    for (const i of [F.rIris, F.lIris]) dctx.fillRect(k[i].x * sx - 2, k[i].y * sy - 2, 4, 4);
    dctx.fillStyle = '#e6e4dd';
    for (const i of [F.rOuter, F.rInner, F.lInner, F.lOuter, F.rTop, F.rBottom, F.lTop, F.lBottom, F.nose]) dctx.fillRect(k[i].x * sx - 1, k[i].y * sy - 1, 2, 2);
  }
  dctx.restore();
  dctx.fillStyle = state.watching ? '#2fbf71' : '#ff2a1f';
  dctx.fillRect(0, h - 4, w, 4);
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
  mk('start over', reset);
  mk('copy settings', async () => {
    const text = JSON.stringify(params, null, 2);
    console.log('[11] settings', text);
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
  if (key === 'f') setInput('face');
  if (key === 'm') setInput('mouse');
  if (key === 'c') calibrate();
  if (key === 'r') reset();
  if (key === 'p') panel.classList.toggle('hidden');
  if (key === 'v') {
    video.classList.toggle('off');
    debugCanvas.classList.toggle('off', video.classList.contains('off'));
  }
});

const hud = createHud(
  document.getElementById('hud'),
  '11 · It builds slow',
  `<kbd>F</kbd> faceMesh <kbd>M</kbd> mouse <kbd>C</kbd> calibrate<br>
   <kbd>R</kbd> start over <kbd>P</kbd> panel <kbd>V</kbd> eyes<br>
   <kbd>Tab</kbd> hide`
);
const fps = new Fps();
function updateHud() {
  const isFace = state.input === 'face';
  hud.set('input', isFace ? 'faceMesh (eyes)' : 'mouse (idle)');
  hud.set('status', isFace && state.status === 'ready' && rate.value === 0 ? 'running, no results yet' : state.status);
  hud.set('load time', isFace ? (state.loadTime ? `${state.loadTime} ms` : '…') : '–');
  hud.set('detections/s', isFace ? rate.value : '–');
  hud.set('face', isFace ? (eye.found ? 'found' : 'not found') : '–');
  hud.set('gaze x / y', isFace ? `${(eye.gazeX - eye.base.gazeX).toFixed(2)} / ${(eye.gazeY - eye.base.gazeY).toFixed(2)}` : '–');
  hud.set('head turn', isFace ? (eye.turn - eye.base.turn).toFixed(2) : '–');
  hud.set('eyes open', isFace ? eye.open.toFixed(2) : '–');
  hud.set('watching', state.watching ? 'yes (frozen)' : 'NO (creeping)');
  hud.set('grown', `${Math.round(state.growth * 100)}%`);
  hud.set('error', errors.last || 'none');
  hud.set('fps', fps.tick());
}

resize();
buildPanel();
gsap.ticker.add(render);
setInput('face');
