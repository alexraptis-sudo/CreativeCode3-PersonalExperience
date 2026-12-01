// 11 · IT BUILDS SLOW
// The longer you look at the screen, the more ASCII eyes gather around the text: slowly
// at first, then faster. They watch the text (some watch your cursor). Look away and they
// close, one by one, and disappear; look back and it starts again.
//
// This happens on two lines (the ones marked `trigger` in LINES): the story waits there, the
// eyes gather and the line scrambles into a random red prompt from PROMPT_POOL ("are they
// looking?", "someone behind you is watching", "look back at them"…), a new random one at
// every step; with lots of eyes (FINAL_AT) it becomes "LOOK AWAY LOOK AWAY LOOK AWAY". As soon as you look away to check, it all resets (eyes gone, line back to the
// story); when you look back the next line appears. The other lines just flow.
//
// faceMesh works as a simple eye tracker: it checks where your irises sit between the
// corners of your eyes, and which way your head is turned. "Looking" = a face is found,
// eyes are open, and the head isn't turned too far / the irises aren't too far to one side
// (compared to your own "looking at the screen", measured with C).
// Mouse fallback: moving the mouse counts as looking; leave it still to look away.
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

gsap.registerPlugin(ScrambleTextPlugin);

const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');
const video = document.getElementById('video');
const debugCanvas = document.getElementById('eyes');
const dctx = debugCanvas.getContext('2d');
const errors = errorCatcher();
const rate = new RateCounter();

// ---------- settings ----------

const DEFAULTS = {
  storyPerSecond: 0.05, // how fast the story moves on while you look at the screen (1 = all of it)
  firstEyeAfter: 2.5, // seconds of looking before the first eye shows up
  spawnRate: 0.6, // eyes per second at first...
  spawnRamp: 0.25, // ...and how much faster it gets every second you keep looking
  maxEyes: 34,
  readTime: 3, // seconds a new story line stays readable before it can turn into a prompt
  awayAfter: 0.2, // seconds of looking away before it counts
  gazeLimit: 0.16, // how far the irises can move off-centre and still count as looking
  turnLimit: 0.22, // how far the head can turn and still count as looking
  mouseIdle: 1.2, // mouse: seconds without moving before it counts as looking away
  eyeSize: 11, // px (font size of the eye characters)
  fadeIn: 1.1, // seconds for an eye to appear
  closeTime: 0.45, // seconds to close once you look away
  redShare: 0.4, // share of eyes with a red iris
  look: 'dark',
};

const PANEL = [
  { group: 'eyes appearing (while you look)' },
  { key: 'firstEyeAfter', label: 'first eye after (s)', min: 0, max: 15, step: 0.5 },
  { key: 'spawnRate', label: 'eyes per second (start)', min: 0.05, max: 2, step: 0.05 },
  { key: 'spawnRamp', label: 'speeds up by (per s)', min: 0, max: 0.6, step: 0.01 },
  { key: 'maxEyes', label: 'max eyes', min: 4, max: 80, step: 1 },
  { key: 'storyPerSecond', label: 'story per second', min: 0.005, max: 0.2, step: 0.005 },
  { key: 'readTime', label: 'new line readable for (s)', min: 0, max: 6, step: 0.1 },
  { group: 'eyes' },
  { key: 'eyeSize', label: 'eye size', min: 6, max: 22, step: 1 },
  { key: 'fadeIn', label: 'fade in (s)', min: 0.2, max: 5, step: 0.1 },
  { key: 'closeTime', label: 'close (s)', min: 0.2, max: 4, step: 0.1 },
  { key: 'redShare', label: 'red irises', min: 0, max: 1, step: 0.01 },
  { group: 'eye tracking' },
  { key: 'awayAfter', label: 'away after (s)', min: 0, max: 2, step: 0.05 },
  { key: 'gazeLimit', label: 'iris off-centre limit', min: 0.04, max: 0.4, step: 0.01 },
  { key: 'turnLimit', label: 'head turn limit', min: 0.05, max: 0.6, step: 0.01 },
  { key: 'mouseIdle', label: 'mouse idle (s)', min: 0.2, max: 4, step: 0.1 },
  { group: 'look' },
  { key: 'look', label: 'background', options: ['dark', 'light'] },
];

// red prompts: on the lines marked `trigger`, the newest line turns into one of these as the
// eyes add up. Every step (an eye count in PROMPT_STEPS) picks a random one from the pool.
const PROMPT_POOL = [
  'are they looking?',
  'check if they’re looking',
  'are they watching?',
  'someone behind you is watching',
  'who’s looking at me',
  'look back at them',
  'look away',
];
const PROMPT_STEPS = [6, 10, 14, 18]; // the first prompt waits until a few eyes have gathered
// with this many eyes on screen it stops being subtle
const FINAL_AT = 24;
const FINAL_PROMPT = 'LOOK AWAY LOOK AWAY LOOK AWAY';

const STORAGE_KEY = 'builds-slow-v10';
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

// the story: lines appear as you read (`at` = how far along). On lines with `trigger`, the eyes
// come, the story waits, and it only moves on once you've looked away to check.
const LINES = [
  { at: 0, text: 'Social anxiety builds slow.' },
  { at: 0.04, text: 'For me, it crept in without me realising it was there.', trigger: true },
  { at: 0.25, text: 'It was things like my weight and the way I looked that led to people not wanting me around.' },
  { at: 0.5, text: 'My style, my hobbies and my interests were targeted as well.', trigger: true },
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
  lookingFor: 0, // seconds of looking at the screen in a row
  checked: false, // you looked away while a prompt was up: the next line comes when you look back
  done: new Set(), // trigger lines you've already checked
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
const cursor = { x: -1, y: -1, seen: false };
window.addEventListener('pointermove', (e) => {
  lastMouseMove = performance.now();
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
let lineShownAt = 0; // when the newest line appeared
function updateLines() {
  while (shown < LINES.length && state.growth >= LINES[shown].at) {
    // a new line only appears while you're looking: you come back and it's there
    gsap.to(lineEls[shown], { opacity: 1, y: 0, duration: 0.8, ease: 'power2.out', delay: shown < 2 ? 0.3 + shown * 0.8 : 0 });
    lineShownAt = performance.now() + (shown < 2 ? (0.3 + shown * 0.8) * 1000 : 0);
    // older lines dim (the text, not its background, so they stay readable over the noise)
    lineEls.slice(0, shown).forEach((el, i) => i !== promptLine && gsap.to(el, { color: i < shown - 2 ? LOOKS[params.look].dim : LOOKS[params.look].mid, duration: 0.8 }));
    shown++;
  }
}

function reset() {
  state.growth = 0;
  state.checked = false;
  state.done.clear();
  state.lookingFor = 0;
  promptLine = -1;
  promptStep = -1;
  lineEls.forEach((el, i) => (el.textContent = LINES[i].text));
  eyes = [];
  shown = 0;
  gsap.killTweensOf(lineEls);
  gsap.set(lineEls, { opacity: 0, y: 10, color: '' });
}

function flash(text) {
  const el = document.getElementById('flash');
  el.textContent = text;
  gsap.fromTo(el, { opacity: 1 }, { opacity: 0, duration: 0.8, delay: 1.5 });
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
  const maxOff = 0.42; // how far the iris can move inside the eye (eye units)

  if (state.watching && triggerActive()) {
    // looking at the screen during a trigger line: eyes keep coming, slowly at first, then faster
    if (state.lookingFor > params.firstEyeAfter) {
      spawnAcc += dt * (params.spawnRate + params.spawnRamp * (state.lookingFor - params.firstEyeAfter));
      while (spawnAcc >= 1) {
        spawnAcc -= 1;
        if (eyes.filter((e) => e.mode === 'looking').length < params.maxEyes) spawn();
      }
    }
  } else {
    spawnAcc = 0;
  }

  // eyes only live on a trigger line you haven't checked yet, and only while you look
  const stay = state.watching && triggerActive();
  for (const e of eyes) {
    e.timer += dt;
    let tx = 0;
    let ty = 0;
    if (stay) {
      // they watch the text, or your cursor; one that was closing opens again
      if (e.mode !== 'looking') {
        e.mode = 'looking';
        e.timer = 0;
      }
      e.alpha = Math.min(1, e.alpha + dt / params.fadeIn);
      e.open = Math.min(1, e.open + dt * 4);
      const aimX = e.target === 'cursor' && cursor.seen ? cursor.x : textX;
      const aimY = e.target === 'cursor' && cursor.seen ? cursor.y : textY;
      const dx = aimX - e.x;
      const dy = aimY - e.y;
      const d = Math.hypot(dx, dy) || 1;
      tx = (dx / d) * maxOff * Math.min(1, d / 200) + Math.sin(time * 1.3 + e.wobble) * 0.03;
      ty = (dy / d) * 0.22 * Math.min(1, d / 200);
    } else {
      // you looked away: they close, one by one, and disappear
      if (e.mode === 'looking') {
        e.mode = 'closing';
        e.timer = -Math.random() * 0.35;
      }
      if (e.timer > 0) {
        e.open = Math.max(0, e.open - dt / params.closeTime);
        if (e.open === 0) e.alpha = Math.max(0, e.alpha - dt / 0.2);
      }
    }
    const k = Math.min(1, dt * 7);
    e.px += (tx - e.px) * k;
    e.py += (ty - e.py) * k;
  }
  eyes = eyes.filter((e) => e.alpha > 0.01 || e.mode === 'looking');
}

// ---------- prompts: story lines morph into red prompts as the eyes add up ----------
// only the newest story line is taken over; when a new line arrives the old one goes back to the story
let promptLine = -1; // which line is showing a prompt (-1 = none)
let promptStep = -1; // which prompt it shows
function morphTo(el, text, color) {
  gsap.to(el, { duration: 0.6, scrambleText: { text, chars: '░▒▓/\\|_-=+*#·', speed: 0.8 }, color, ease: 'none', overwrite: true });
}
function lineColor(i) {
  const look = LOOKS[params.look];
  return i === shown - 1 ? look.fg : i < shown - 2 ? look.dim : look.mid;
}
function restoreLine() {
  if (promptLine < 0) return;
  morphTo(lineEls[promptLine], LINES[promptLine].text, lineColor(promptLine));
  promptLine = -1;
  promptStep = -1;
}
// the newest line is a trigger line you haven't checked yet: eyes come, the story waits
function triggerActive() {
  const i = shown - 1;
  return i >= 0 && LINES[i].trigger && !state.done.has(i);
}
function updatePrompts() {
  const n = eyes.filter((e) => e.mode === 'looking' && e.alpha > 0.3).length;
  const step = n >= FINAL_AT ? PROMPT_STEPS.length : PROMPT_STEPS.filter((min) => n >= min).length - 1; // -1 = no prompt
  const newest = shown - 1;
  const readable = performance.now() - lineShownAt < params.readTime * 1000;
  if (step < 0 || newest < 0 || !triggerActive()) return restoreLine();
  if (promptLine !== newest) {
    if (readable) return restoreLine(); // give the new line a moment to be read first
    restoreLine();
    promptLine = newest;
  } else if (step === promptStep) {
    return;
  }
  promptStep = step;
  if (step >= PROMPT_STEPS.length) {
    promptText = FINAL_PROMPT; // lots of eyes: spell it out
  } else {
    // a random prompt, never the one that's already showing
    const current = lineEls[newest].textContent;
    const options = PROMPT_POOL.filter((p) => p !== current && p !== promptText);
    promptText = options[Math.floor(Math.random() * options.length)];
  }
  morphTo(lineEls[newest], promptText, LOOKS[params.look].accent);
}
let promptText = '';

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
  const now = performance.now();

  // watching or not (with a short delay before "away" counts)
  const watchingNow = isWatching(now);
  state.awayFor = watchingNow ? 0 : state.awayFor + dt;
  state.watching = state.awayFor < params.awayAfter;
  state.lookingFor = state.watching ? state.lookingFor + dt : 0;
  // a prompt is up: the story waits until you look away to check
  if (!state.watching && promptLine >= 0) {
    state.checked = true;
    state.done.add(promptLine); // this trigger line is done
  }
  if (state.watching) {
    if (state.checked) {
      // you checked: everything starts over, and the story moves on to the next line
      state.checked = false;
      state.lookingFor = 0;
      if (shown < LINES.length) state.growth = Math.max(state.growth, LINES[shown].at);
    } else if (!triggerActive()) {
      state.growth = Math.min(1, state.growth + params.storyPerSecond * dt);
    }
    updateLines();
  }

  const look = LOOKS[params.look];
  document.body.style.setProperty('--fg', look.fg);
  document.body.style.setProperty('--bg', look.bg);
  updateEyes(dt, time);
  updatePrompts();
  ctx.fillStyle = look.bg;
  ctx.fillRect(0, 0, W, H);
  drawEyes();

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
  hud.set('watching', state.watching ? `yes (${state.lookingFor.toFixed(1)} s): they come` : 'no: they close');
  hud.set('story', `${Math.round(state.growth * 100)}%`);
  hud.set('eyes', eyes.length);
  hud.set('error', errors.last || 'none');
  hud.set('fps', fps.tick());
}

resize();
buildPanel();
gsap.ticker.add(render);
setInput('face');
