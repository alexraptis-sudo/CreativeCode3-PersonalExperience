// 11 · IT BUILDS SLOW
// While you read, ASCII eyes start to appear around the text: slowly at first, faster
// the longer you keep reading. They watch the text (some watch where you look). To make
// one go away you have to look at it: it turns to stare back at you, then slowly closes
// and disappears. Looking at them takes the pressure off for a moment, then it builds again.
//
// faceMesh works as a rough eye tracker: where the irises sit in the eyes, plus which way
// the head points, mapped to a point on the screen with a 5-dot calibration (C). It's not
// precise, so looking "at" an eye means getting your gaze within a generous radius of it
// for a moment. A faint ring shows where it thinks you look; it fills red while you hold
// your gaze on an eye. Mouse fallback: the cursor is your gaze, hover over the eyes.
//
//   F = faceMesh   M = mouse   C = calibrate (5 dots: look at each, press space; Esc cancels)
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
  storyPerSecond: 0.035, // how fast the story moves on while you read (1 = all of it)
  firstEyeAfter: 3, // seconds of reading before the first eye shows up
  spawnRate: 0.25, // eyes per second at first...
  spawnRamp: 0.12, // ...and how much faster it gets every second you keep reading
  maxEyes: 30,
  dwell: 0.45, // seconds you have to look at an eye before it notices
  catchRadius: 0.13, // how close your gaze has to be to an eye (share of the screen width)
  smoothing: 0.12, // how much the gaze point is smoothed (lower = steadier, slower)
  showGaze: true, // faint ring where the tracker thinks you look
  eyeSize: 11, // px (font size of the eye characters)
  fadeIn: 2, // seconds for an eye to appear
  stare: 0.6, // seconds they stare at you before closing
  closeTime: 1.2, // seconds to close
  redShare: 0.15, // share of eyes with a red iris
  look: 'dark',
};

const PANEL = [
  { group: 'eyes appearing' },
  { key: 'firstEyeAfter', label: 'first eye after (s)', min: 0, max: 15, step: 0.5 },
  { key: 'spawnRate', label: 'eyes per second (start)', min: 0.05, max: 2, step: 0.05 },
  { key: 'spawnRamp', label: 'speeds up by (per s)', min: 0, max: 0.6, step: 0.01 },
  { key: 'maxEyes', label: 'max eyes', min: 4, max: 80, step: 1 },
  { key: 'storyPerSecond', label: 'story per second reading', min: 0.005, max: 0.2, step: 0.005 },
  { group: 'looking at them' },
  { key: 'dwell', label: 'look at an eye for (s)', min: 0.1, max: 2, step: 0.05 },
  { key: 'catchRadius', label: 'catch radius', min: 0.04, max: 0.35, step: 0.01 },
  { key: 'smoothing', label: 'gaze smoothing', min: 0.03, max: 0.5, step: 0.01 },
  { key: 'showGaze', label: 'show where you look', toggle: true },
  { group: 'eyes' },
  { key: 'eyeSize', label: 'eye size', min: 6, max: 22, step: 1 },
  { key: 'fadeIn', label: 'fade in (s)', min: 0.2, max: 5, step: 0.1 },
  { key: 'stare', label: 'stare at you (s)', min: 0, max: 3, step: 0.1 },
  { key: 'closeTime', label: 'close (s)', min: 0.2, max: 4, step: 0.1 },
  { key: 'redShare', label: 'red irises', min: 0, max: 1, step: 0.01 },
  { group: 'look' },
  { key: 'look', label: 'background', options: ['dark', 'light'] },
];

const STORAGE_KEY = 'builds-slow-v5';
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
  light: { bg: '#f4f3ef', fg: '#0b0b0d', eye: '#77756f', pupil: '#0b0b0d', accent: '#ff2a1f', dim: '#4a4946', mid: '#8a8882' },
  dark: { bg: '#0b0b0d', fg: '#e6e4dd', eye: '#9a9892', pupil: '#e6e4dd', accent: '#ff2a1f', dim: '#4a4946', mid: '#8a8882' },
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
  growth: 0, // 0 → 1: how far the story is
  readingFor: 0, // seconds of reading since you last looked at an eye
  gaze: { x: -1, y: -1, ok: false }, // where you're looking on screen
  onEye: false,
};
const eye = {
  found: false,
  hx: 0, hy: 0, // raw gaze signal: irises in the eyes + head turn / tilt
  open: 1,
  lastSeen: 0,
  pts: null,
};
// 5-point calibration: what the raw gaze signal is when you look at the centre, left, right, top, bottom
let calib = null;
try {
  calib = JSON.parse(localStorage.getItem(STORAGE_KEY + '-calib') || 'null');
} catch {
  calib = null;
}

// ---------- faceMesh: a simple eye tracker ----------

// landmark numbers (MediaPipe face mesh, with refineLandmarks)
const F = {
  rIris: 468, lIris: 473,
  rOuter: 33, rInner: 133, rTop: 159, rBottom: 145,
  lInner: 362, lOuter: 263, lTop: 386, lBottom: 374,
  nose: 1, faceLeft: 234, faceRight: 454, forehead: 10, chin: 152,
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
  // head tilt (up / down): where the nose sits between forehead and chin
  const tilt = (p(F.nose).y - p(F.forehead).y) / (p(F.chin).y - p(F.forehead).y || 1) - 0.5;
  // one signal per axis: where the irises sit in the eyes, plus where the head points
  const hx = gx + turn * 0.6;
  const hy = gy + tilt * 1.2;
  const k1 = 0.35;
  eye.hx += (hx - eye.hx) * k1;
  eye.hy += (hy - eye.hy) * k1;
  eye.open += (open - eye.open) * k1;
  eye.found = true;
  eye.lastSeen = performance.now();
  eye.pts = k;
}

// raw gaze signal → a point on the screen (straight lines through the calibration points)
function gazeOnScreen() {
  if (state.input === 'mouse') return cursor.seen ? { x: cursor.x, y: cursor.y, ok: true } : { x: -1, y: -1, ok: false };
  if (!eye.found || performance.now() - eye.lastSeen > 400 || eye.open < 0.12) return { x: -1, y: -1, ok: false };
  const c = calib?.b ? calib : { c: [0, 0], l: [-0.12, 0], r: [0.12, 0], t: [0, -0.08], b: [0, 0.08] }; // rough guess until calibrated
  const sx = (c.r[0] - c.l[0]) || 0.1;
  const sy = (c.b[1] - c.t[1]) || 0.1;
  const x = W / 2 + ((eye.hx - c.c[0]) / sx) * (W * 0.8);
  const y = H / 2 + ((eye.hy - c.c[1]) / sy) * (H * 0.76);
  return { x: Math.max(0, Math.min(W, x)), y: Math.max(0, Math.min(H, y)), ok: true };
}

// ---------- calibration: look at 5 dots, press space at each ----------
const CALIB_POINTS = [
  ['c', 0.5, 0.5],
  ['l', 0.1, 0.5],
  ['r', 0.9, 0.5],
  ['t', 0.5, 0.12],
  ['b', 0.5, 0.88],
];
let calibStep = -1;
const calibEl = document.getElementById('calib');
function startCalibration() {
  if (state.input !== 'face') return flash('calibration is for the camera (F)');
  calibStep = 0;
  calib = {};
  showCalibStep();
}
function showCalibStep() {
  const [, fx, fy] = CALIB_POINTS[calibStep];
  calibEl.classList.add('on');
  calibEl.querySelector('.dot').style.left = `${fx * 100}%`;
  calibEl.querySelector('.dot').style.top = `${fy * 100}%`;
  calibEl.querySelector('.msg').textContent = `look at the dot and press space (${calibStep + 1} / ${CALIB_POINTS.length})`;
}
function recordCalibStep() {
  const [key] = CALIB_POINTS[calibStep];
  calib[key] = [eye.hx, eye.hy];
  calibStep++;
  if (calibStep < CALIB_POINTS.length) return showCalibStep();
  calibStep = -1;
  calibEl.classList.remove('on');
  try {
    localStorage.setItem(STORAGE_KEY + '-calib', JSON.stringify(calib));
  } catch {
    // fine
  }
  flash('calibrated');
}

// ---------- input ----------

let model = null;
async function setInput(kind) {
  model?.detectStop?.();
  hideNotice();
  state.input = kind;
  if (kind === 'mouse') {
    state.status = 'ready';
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
  showNotice(`${message} Switched to mouse: the cursor is your gaze. Hover over the eyes to make them go.`, 'Try the camera again', () => setInput('face'));
}
const cursor = { x: -1, y: -1, seen: false };
window.addEventListener('pointermove', (e) => {
  cursor.x = e.clientX;
  cursor.y = e.clientY;
  cursor.seen = true;
});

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
    gsap.to(lineEls[shown], { opacity: 1, y: 0, duration: 1.4, ease: 'sine.out', delay: shown < 2 ? 0.6 + shown * 1.2 : 0 });
    // older lines dim (the text, not its background, so they stay readable over the noise)
    lineEls.slice(0, shown).forEach((el, i) => gsap.to(el, { color: i < shown - 2 ? LOOKS[params.look].dim : LOOKS[params.look].mid, duration: 1.4 }));
    shown++;
  }
}

function reset() {
  state.growth = 0;
  state.readingFor = 0;
  eyes = [];
  shown = 0;
  gsap.killTweensOf(lineEls);
  gsap.set(lineEls, { opacity: 0, y: 10, color: '' });
}

function flash(text, hold = 1.5) {
  const el = document.getElementById('flash');
  el.textContent = text;
  gsap.fromTo(el, { opacity: 1 }, { opacity: 0, duration: 0.8, delay: hold });
}

// ---------- ASCII eyes ----------
// Each eye is a small grid of characters (EYE_COLS × EYE_ROWS), shaded like the reference:
// an almond shape with brighter lid lines, a dense iris of heavy characters, a dark pupil
// with a highlight, a sparse white, and a faint halo of dots around it. The iris moves
// smoothly inside the eye; closing brings the top lid down over it. Each row is drawn as
// one string (plus one for the iris), so an eye costs ~14 fillText calls.
const EYE_COLS = 19;
const EYE_ROWS = 7;
const RAMP = " .,:;clodxkO0KXWM"; // light → heavy
const CHAR_ASPECT = 0.55; // a character is roughly this wide compared to its height

// how heavy the character at (u, v) is, and whether it belongs to the iris
// u: -1..1 across the eye, v: -1..1 top to bottom; px, py: pupil offset; open: 0..1
function shadeEye(u, v, px, py, open, seed) {
  const w = Math.max(0, 1 - u * u);
  const top = -0.92 * open * Math.pow(w, 0.75) + 0.6 * (1 - open) * w; // the top lid comes down as it closes
  const bottom = 0.6 * Math.pow(w, 0.9);
  const inside = v > top && v < bottom;
  const dTop = Math.abs(v - top);
  const dBottom = Math.abs(v - bottom);
  // lid lines: the top one heavier (lashes), the bottom one lighter
  if (w > 0.02 && dTop < 0.16) return [0.55 + 0.35 * w * (1 - dTop / 0.16), false];
  if (w > 0.02 && dBottom < 0.13 && open > 0.08) return [0.3 + 0.25 * w * (1 - dBottom / 0.13), false];
  if (!inside) {
    // a faint halo of dots around the eye
    const halo = Math.min(Math.abs(v - top), Math.abs(v - bottom), Math.max(0, Math.abs(u) - 1) * 3);
    const h = Math.sin(u * 91.7 + v * 47.3 + seed) * 43758.5453;
    return halo < 0.45 && h - Math.floor(h) < 0.35 ? [0.08, false] : [0, false];
  }
  // iris + pupil
  const du = (u - px) / 0.42;
  const dv = ((v - py) * CHAR_ASPECT * 2.2) / 0.42;
  const d = Math.hypot(du, dv);
  if (d < 1) {
    if (d < 0.36) {
      // pupil: dark, with a small highlight up and to the side
      if (Math.hypot(du + 0.12, dv + 0.12) < 0.13) return [0.6, true];
      return [0, true];
    }
    const ring = 1 - Math.abs(d - 0.68) / 0.32; // heaviest in the middle of the iris
    return [0.6 + 0.4 * ring, true];
  }
  // the white: sparse
  return [0.06 + 0.06 * (1 - Math.abs(u)), false];
}

function eyeRows(e) {
  const rows = [];
  const iris = [];
  for (let r = 0; r < EYE_ROWS; r++) {
    let line = '';
    let irisLine = '';
    const v = ((r + 0.5) / EYE_ROWS) * 2 - 1;
    for (let c = 0; c < EYE_COLS; c++) {
      const u = ((c + 0.5) / EYE_COLS) * 2 - 1;
      const [val, isIris] = shadeEye(u, v, e.px, e.py, e.open, e.wobble);
      const ch = val <= 0.02 ? ' ' : RAMP[Math.min(RAMP.length - 1, Math.max(1, Math.round(val * (RAMP.length - 1))))];
      if (isIris) {
        line += ' ';
        irisLine += ch;
      } else {
        line += ch;
        irisLine += ' ';
      }
    }
    rows.push(line);
    iris.push(irisLine);
  }
  return { rows, iris };
}

let eyes = []; // { x, y, alpha, open, px, py, target, red, mode, timer }

let W = 0;
let H = 0;
let charW = 9;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
function rebuild() {}
window.addEventListener('resize', resize);

const textBox = () => linesEl.getBoundingClientRect();

// a new eye somewhere free: not on the text, not on another eye
function spawn() {
  const size = params.eyeSize;
  const ew = charW * EYE_COLS;
  const eh = size * EYE_ROWS;
  const box = textBox();
  for (let tries = 0; tries < 30; tries++) {
    const x = ew / 2 + Math.random() * (W - ew);
    const y = eh / 2 + Math.random() * (H - eh);
    const onText = x > box.left - ew * 0.6 && x < box.right + ew * 0.6 && y > box.top - eh * 0.8 && y < box.bottom + eh * 0.8;
    if (onText) continue;
    if (eyes.some((e) => Math.abs(e.x - x) < ew * 1.1 && Math.abs(e.y - y) < eh * 1.1)) continue;
    eyes.push({
      x, y,
      alpha: 0,
      open: 1,
      px: 0, py: 0,
      target: Math.random() < 0.5 ? 'text' : 'cursor', // what it looks at
      red: Math.random() < params.redShare,
      mode: 'looking', // looking → caught (stares at you) → closing → gone
      timer: 0,
      wobble: Math.random() * 10,
    });
    return;
  }
}

let spawnAcc = 0;
function updateEyes(dt, time) {
  const box = textBox();
  const textX = box.left + box.width / 2;
  const textY = box.top + box.height / 2;
  const g = state.gaze;
  const catchR = params.catchRadius * W;

  // which eyes are you looking at?
  state.onEye = false;
  for (const e of eyes) {
    const near = g.ok && e.mode === 'looking' && Math.hypot(g.x - e.x, g.y - e.y) < catchR;
    e.dwell = near ? (e.dwell ?? 0) + dt : Math.max(0, (e.dwell ?? 0) - dt * 2);
    if (near) state.onEye = true;
    if (e.mode === 'looking' && e.dwell >= params.dwell) {
      // noticed: it stares back at you, then closes
      e.mode = 'caught';
      e.timer = 0;
      state.readingFor = 0; // looking at them takes the pressure off for a moment
    }
  }

  // reading (gaze found, not on an eye): eyes keep coming, slowly, then faster
  const reading = g.ok && !state.onEye;
  if (reading) {
    state.readingFor += dt;
    state.growth = Math.min(1, state.growth + params.storyPerSecond * dt);
    if (state.readingFor > params.firstEyeAfter) {
      spawnAcc += dt * (params.spawnRate + params.spawnRamp * (state.readingFor - params.firstEyeAfter));
      while (spawnAcc >= 1) {
        spawnAcc -= 1;
        if (eyes.filter((e) => e.mode === 'looking').length < params.maxEyes) spawn();
      }
    }
  }

  for (const e of eyes) {
    e.timer += dt;
    let tx = 0;
    let ty = 0;
    if (e.mode === 'looking') {
      // watching the text (or, for some, where you're looking): half-turned, like people glancing over
      e.alpha = Math.min(1, e.alpha + dt / params.fadeIn);
      const aimX = e.target === 'cursor' && g.ok ? g.x : textX;
      const aimY = e.target === 'cursor' && g.ok ? g.y : textY;
      const dx = aimX - e.x;
      const dy = aimY - e.y;
      const d = Math.hypot(dx, dy) || 1;
      tx = (dx / d) * 0.42 * Math.min(1, d / 200) + Math.sin(time * 1.3 + e.wobble) * 0.03;
      ty = (dy / d) * 0.22 * Math.min(1, d / 200);
      // while you look at it, it starts to turn towards you
      const k = Math.min(1, (e.dwell ?? 0) / params.dwell);
      tx *= 1 - k;
      ty *= 1 - k;
    } else {
      // caught: stares straight at you, then slowly closes and disappears
      if (e.mode === 'caught' && e.timer > params.stare) {
        e.mode = 'closing';
        e.timer = 0;
      }
      if (e.mode === 'closing') {
        e.open = Math.max(0, e.open - dt / params.closeTime);
        if (e.open === 0) e.alpha = Math.max(0, e.alpha - dt / 0.5);
      }
    }
    const k = Math.min(1, dt * (e.mode === 'looking' ? 4 : 10));
    e.px += (tx - e.px) * k;
    e.py += (ty - e.py) * k;
  }
  eyes = eyes.filter((e) => e.alpha > 0.01 || e.mode === 'looking');
}

function drawEyes() {
  const look = LOOKS[params.look];
  const size = params.eyeSize;
  ctx.font = `600 ${size}px ui-monospace, 'SF Mono', Menlo, monospace`;
  charW = ctx.measureText('M').width;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const lh = size; // tight rows, like the reference
  for (const e of eyes) {
    if (e.alpha <= 0.01) continue;
    const { rows, iris } = eyeRows(e);
    const x0 = e.x - (EYE_COLS * charW) / 2;
    const y0 = e.y - ((EYE_ROWS - 1) * lh) / 2;
    ctx.globalAlpha = e.alpha;
    ctx.fillStyle = look.eye;
    rows.forEach((row, i) => ctx.fillText(row, x0, y0 + i * lh));
    // the iris: brighter, and red for some eyes; it stares a bit harder when it's caught
    ctx.fillStyle = e.red ? look.accent : look.pupil;
    iris.forEach((row, i) => ctx.fillText(row, x0, y0 + i * lh));
  }
  ctx.globalAlpha = 1;
}

function render(time, deltaMs) {
  const dt = Math.min(0.05, deltaMs / 1000);

  // where you're looking, smoothed (the camera estimate is jittery)
  const g = gazeOnScreen();
  if (g.ok) {
    const k = state.input === 'mouse' ? 1 : params.smoothing;
    if (!state.gaze.ok) state.gaze = { ...g };
    state.gaze.x += (g.x - state.gaze.x) * k;
    state.gaze.y += (g.y - state.gaze.y) * k;
  }
  state.gaze.ok = g.ok && calibStep < 0;
  updateLines();

  const look = LOOKS[params.look];
  document.body.style.setProperty('--fg', look.fg);
  document.body.style.setProperty('--bg', look.bg);
  updateEyes(dt, time);
  ctx.fillStyle = look.bg;
  ctx.fillRect(0, 0, W, H);
  drawEyes();

  // faint ring where the tracker thinks you look (fills up while you look at an eye)
  if (params.showGaze && state.gaze.ok && state.input === 'face') {
    const r = params.catchRadius * W * 0.5;
    ctx.strokeStyle = look.eye;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(state.gaze.x, state.gaze.y, r, 0, Math.PI * 2);
    ctx.stroke();
    const dwell = Math.max(0, ...eyes.map((e) => (e.mode === 'looking' ? (e.dwell ?? 0) : 0)));
    if (dwell > 0) {
      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = look.accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(state.gaze.x, state.gaze.y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, dwell / params.dwell));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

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
  dctx.fillStyle = state.gaze.ok ? '#2fbf71' : '#ff2a1f';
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
  if (calibStep >= 0) {
    if (e.key === ' ') {
      e.preventDefault();
      recordCalibStep();
    }
    if (e.key === 'Escape') {
      calibStep = -1;
      calibEl.classList.remove('on');
      calib = null;
    }
    return;
  }
  const key = e.key.toLowerCase();
  if (key === 'f') setInput('face').then(() => state.input === 'face' && !calib && flash('press C to calibrate the eye tracking (5 dots)', 5));
  if (key === 'm') setInput('mouse');
  if (key === 'c') startCalibration();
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
  `<kbd>F</kbd> faceMesh <kbd>M</kbd> mouse <kbd>C</kbd> calibrate (5 dots)<br>
   <kbd>R</kbd> start over <kbd>P</kbd> panel <kbd>V</kbd> eyes<br>
   <kbd>Tab</kbd> hide`
);
const fps = new Fps();
function updateHud() {
  const isFace = state.input === 'face';
  hud.set('input', isFace ? 'faceMesh (eyes)' : 'mouse (cursor = gaze)');
  hud.set('status', isFace && state.status === 'ready' && rate.value === 0 ? 'running, no results yet' : state.status);
  hud.set('load time', isFace ? (state.loadTime ? `${state.loadTime} ms` : '…') : '–');
  hud.set('detections/s', isFace ? rate.value : '–');
  hud.set('face', isFace ? (eye.found ? 'found' : 'not found') : '–');
  hud.set('calibrated', isFace ? (calib?.b ? 'yes' : 'no (press C)') : '–');
  hud.set('gaze', state.gaze.ok ? `${Math.round(state.gaze.x)}, ${Math.round(state.gaze.y)}` : 'lost');
  hud.set('reading for', `${state.readingFor.toFixed(1)} s`);
  hud.set('on an eye', state.onEye ? 'yes' : 'no');
  hud.set('eyes', eyes.length);
  hud.set('story', `${Math.round(state.growth * 100)}%`);
  hud.set('error', errors.last || 'none');
  hud.set('fps', fps.tick());
}

resize();
buildPanel();
gsap.ticker.add(render);
setInput('face').then(() => state.input === 'face' && !calib && flash('press C to calibrate the eye tracking (5 dots)', 5));
