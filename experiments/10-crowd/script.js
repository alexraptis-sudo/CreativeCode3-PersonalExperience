// 10 · CROWD (for the fold / intro)
// You, as a plain dark silhouette, in the middle of a moving pattern of people,
// replicating the reference recording: halftone dots in blue / green / red families
// (light at the edges, dark in the middle, diagonal hatching in the blue), with solid
// black / orange / red / olive blocks in some of the cores. The people are warped
// into the pattern and slowly come and go, so you only sometimes see a person in it.
//
// You're tracked with bodyPose (or a still figure with the mouse) and fade in only
// once the tracking is steady; if it drops out you stay a moment, then fade out.
//
// How it's drawn: every person is a head circle, torso and limb capsules from its 17
// points. On a coarse grid, each cell measures its (noise-warped) distance to the
// people and noise patches: that's the field. Dots are drawn where the field beats a
// Bayer threshold, bigger and darker where it's dense. Blocks go where it's densest.
//
//   B = bodyPose   M = still figure   R = new crowd   P = panel   K = skeletons   V = camera
//
// Everything that shapes the look is in DEFAULTS and in the panel.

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
const KP = {
  nose: 0, leftEye: 1, rightEye: 2, leftEar: 3, rightEar: 4,
  leftShoulder: 5, rightShoulder: 6, leftElbow: 7, rightElbow: 8,
  leftWrist: 9, rightWrist: 10, leftHip: 11, rightHip: 12,
};

function loadBodyPose({ timeout = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof window.ml5 === 'undefined') {
      reject(new Error('ml5 did not load (offline, or the CDN is blocked).'));
      return;
    }
    const started = performance.now();
    let settled = false;
    const timer = setTimeout(() => fail(new Error(`Model took longer than ${timeout / 1000}s to load.`)), timeout);
    // Without p5.js, ml5.bodyPose() returns a Promise, not the model.
    // The real model arrives in the callback (and when the promise resolves).
    function done(model) {
      if (settled) return;
      if (typeof model?.detectStart !== 'function') {
        fail(new Error('bodyPose loaded, but no usable model was returned.'));
        return;
      }
      settled = true;
      clearTimeout(timer);
      const ms = Math.round(performance.now() - started);
      console.log(`[pose] bodyPose ready in ${ms} ms`);
      resolve({ model, loadTime: ms });
    }
    function fail(err) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      console.error('[pose] bodyPose failed', err);
      reject(err);
    }
    try {
      const result = ml5.bodyPose('MoveNet', { flipped: false }, done);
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
function makeMapper(video, getSize) {
  return (px, py) => {
    const { W, H } = getSize();
    const fit = coverFit(video.videoWidth, video.videoHeight, W, H);
    return [W - (fit.x + px * fit.s), fit.y + py * fit.s];
  };
}

// Collects errors from anywhere on the page so the panel can show them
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
const errors = errorCatcher();
const rate = new RateCounter();

// ---------- settings ----------

const DEFAULTS = {
  look: 'light', // light (like the reference) | dark
  cell: 6, // px per dot cell
  crowd: 12, // people in the pattern
  crowdSize: 1.2, // how big they are compared to you
  drift: 0.35, // how much they move
  pattern: 0.85, // 0 = clear figures, 1 = almost pure pattern
  patches: 0.45, // abstract patches between the people
  comeGo: 0.6, // how much the people come and go (0 = always there)
  blocks: 0.35, // how many solid colour blocks appear in the cores
  hatch: 0.7, // diagonal hatching in the blue areas
  fadeIn: 2.5, // seconds for things to fade in
  minConf: 0.35, // tracking confidence before you show up
  debug: false,
};

const PANEL = [
  { group: 'look' },
  { key: 'look', label: 'background', options: ['light', 'dark'] },
  { key: 'cell', label: 'dot spacing', min: 4, max: 14, step: 1, rebuild: true },
  { key: 'blocks', label: 'solid blocks', min: 0, max: 1, step: 0.01 },
  { key: 'hatch', label: 'diagonal hatching', min: 0, max: 1, step: 0.01 },
  { group: 'pattern' },
  { key: 'pattern', label: 'figures ↔ pattern', min: 0, max: 1, step: 0.01 },
  { key: 'patches', label: 'patches in between', min: 0, max: 1, step: 0.01 },
  { key: 'comeGo', label: 'people come and go', min: 0, max: 1, step: 0.01 },
  { key: 'crowd', label: 'people', min: 0, max: 24, step: 1, rebuild: true },
  { key: 'crowdSize', label: 'their size', min: 0.4, max: 2.5, step: 0.05, rebuild: true },
  { key: 'drift', label: 'movement', min: 0, max: 1.5, step: 0.05 },
  { group: 'you' },
  { key: 'fadeIn', label: 'fade in (s)', min: 0.2, max: 6, step: 0.1 },
  { key: 'minConf', label: 'show you above confidence', min: 0.1, max: 0.9, step: 0.01 },
  { key: 'debug', label: 'skeletons', toggle: true },
];

const STORAGE_KEY = 'crowd-settings-v3';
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

// colour families, like the reference: each family goes light (edge) → dark (core)
const FAMILIES = {
  light: [
    ['#c4ecf7', '#62c9e6', '#3a86d9', '#1f33b8', '#0b1660'], // blue
    ['#d2f2b8', '#86d65e', '#bfc23c', '#8f9a22', '#3e4812'], // green / olive
    ['#f7c9c9', '#ef8a8a', '#e3343c', '#c3121f', '#5c0a12'], // red
  ],
  dark: [
    ['#0f2a55', '#1f4fa8', '#2f6fe0', '#45b4e8', '#a8e6f7'],
    ['#1d3a14', '#3f7a2a', '#7fc24c', '#bfc23c', '#e4ec9a'],
    ['#3a0c10', '#7a1820', '#c0262e', '#ef5a5a', '#f7b0b0'],
  ],
};
// solid blocks in the cores: [top colour, bottom colour] (vertical gradient)
const BLOCKS = {
  light: [['#0b0b0d', '#9a9a9a'], ['#ff9a00', '#f4b04a'], ['#f01212', '#f06a6a'], ['#bfc23c', '#d9dc7a'], ['#0b0b0d', '#0b0b0d']],
  dark: [['#f2f0ea', '#6a6a6a'], ['#ff9a00', '#8a5200'], ['#f01212', '#7a0a0a'], ['#bfc23c', '#5a5c1a'], ['#2f6fe0', '#0f2a55']],
};

// ---------- the human figure: 17 MoveNet points ----------
// a standing person, in shoulder widths, around the middle of the shoulders
const TEMPLATE = [
  [0, -0.75], // 0 nose
  [-0.12, -0.85], [0.12, -0.85], // eyes
  [-0.25, -0.8], [0.25, -0.8], // ears
  [-0.5, 0], [0.5, 0], // shoulders
  [-0.62, 0.75], [0.62, 0.75], // elbows
  [-0.66, 1.45], [0.66, 1.45], // wrists
  [-0.32, 1.55], [0.32, 1.55], // hips
  [-0.34, 2.55], [0.34, 2.55], // knees
  [-0.36, 3.5], [0.36, 3.5], // ankles
];
const LIMBS = [
  [5, 7], [7, 9], [6, 8], [8, 10], // arms
  [11, 13], [13, 15], [12, 14], [14, 16], // legs
];

// a figure as shapes: head circle, torso, limbs (capsules), in screen px
function figureShapes(P, unit) {
  const mid = (a, b) => [(P[a][0] + P[b][0]) / 2, (P[a][1] + P[b][1]) / 2];
  const sh = mid(5, 6);
  const hp = mid(11, 12);
  const caps = LIMBS.map(([a, b]) => [P[a][0], P[a][1], P[b][0], P[b][1], unit * 0.21]);
  caps.push([sh[0], sh[1] + unit * 0.2, hp[0], hp[1] - unit * 0.1, unit * 0.5]); // torso
  caps.push([P[5][0], P[5][1], P[6][0], P[6][1], unit * 0.22]); // shoulders
  caps.push([P[11][0], P[11][1], P[12][0], P[12][1], unit * 0.26]); // hips
  caps.push([sh[0], sh[1], P[0][0], P[0][1] + unit * 0.1, unit * 0.13]); // neck
  const head = [P[0][0], P[0][1] - unit * 0.08, unit * 0.34];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of P) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const m = unit * 0.6;
  return { caps, head, box: [x0 - m, y0 - m, x1 + m, y1 + m] };
}

function segDist(x, y, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const l2 = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / l2));
  return Math.hypot(x - ax - vx * t, y - ay - vy * t);
}
// cheap smooth noise (overlapping waves) to make the edges blobby and alive
function wobble(x, y, t) {
  return (Math.sin(x * 0.021 + t * 0.7) * Math.cos(y * 0.017 - t * 0.5) + Math.sin((x - y) * 0.013 + t * 0.4)) * 0.5;
}
// signed distance to a figure (negative = inside)
function figureDist(S, x, y) {
  let d = Math.hypot(x - S.head[0], y - S.head[1]) - S.head[2];
  for (const c of S.caps) {
    const dc = segDist(x, y, c[0], c[1], c[2], c[3]) - c[4];
    if (dc < d) d = dc;
  }
  return d;
}

// ---------- state ----------

const state = { input: 'body', status: 'starting…', camera: false, loadTime: null, conf: 0 };
const you = {
  pts: TEMPLATE.map(() => [0, 0]), // smoothed screen points
  target: TEMPLATE.map(() => [0, 0]),
  unit: 120, // shoulder width in px
  alpha: 0, // how visible you are (fades in and out)
  goodFor: 0, // seconds of good tracking in a row
  lostFor: 99,
  has: false,
};
let crowd = [];
const scene = { amount: 0 }; // overall fade-in

let W = 0;
let H = 0;
let cols = 0;
let rows = 0;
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
  if (state.input === 'mouse') you.has = false; // re-place the still figure
  makeCrowd();
}
window.addEventListener('resize', resize);

// ---------- the crowd ----------

function makeCrowd() {
  const n = Math.round(params.crowd);
  crowd = [];
  for (let i = 0; i < n; i++) {
    // all around you: left and right, near (big, low, cut off by the edges) and far (small, high)
    const depth = Math.random(); // 0 far, 1 near
    const side = i % 2 ? 1 : -1;
    const x = W / 2 + side * (0.14 + Math.random() * 0.42) * W;
    const scale = (0.45 + depth * 1.6) * params.crowdSize;
    crowd.push({
      x,
      y: H * (0.06 + depth * 0.45) + (Math.random() - 0.5) * H * 0.1,
      unit: Math.min(W, H) * 0.11 * scale,
      vx: (Math.random() - 0.5) * 22 * (0.5 + depth),
      phase: Math.random() * 10,
      pose: Math.floor(Math.random() * 4), // 0 stand, 1 arms crossed, 2 hand up, 3 hands in pockets
      family: Math.random() < 0.55 ? 0 : Math.random() < 0.5 ? 1 : 2, // mostly blue, like the reference
      alpha: 0,
      delay: 0.4 + i * 0.18 + Math.random() * 0.4,
      pts: TEMPLATE.map(() => [0, 0]),
    });
  }
  // far ones (small) are drawn first, near ones on top
  crowd.sort((a, b) => a.unit - b.unit);
}

// a crowd member's pose this frame
function posePerson(p, t) {
  const sway = Math.sin(t * 0.8 + p.phase) * 0.06 * params.drift * 2;
  const breathe = Math.sin(t * 1.3 + p.phase) * 0.03;
  const armSwing = Math.sin(t * 1.1 + p.phase) * 0.12 * params.drift;
  TEMPLATE.forEach(([tx, ty], j) => {
    let x = tx;
    let y = ty;
    if (j === 9 || j === 7) x -= armSwing * (j === 9 ? 1 : 0.5);
    if (j === 10 || j === 8) x += armSwing * (j === 10 ? 1 : 0.5);
    if (p.pose === 1 && (j === 9 || j === 10)) [x, y] = j === 9 ? [0.3, 0.85] : [-0.3, 0.9]; // arms crossed
    if (p.pose === 1 && (j === 7 || j === 8)) [x, y] = j === 7 ? [-0.55, 0.8] : [0.55, 0.8];
    if (p.pose === 2 && j === 8) [x, y] = [0.85, -0.2];
    if (p.pose === 2 && j === 10) [x, y] = [0.8, -0.95 + Math.sin(t * 3 + p.phase) * 0.08]; // waving / talking
    if (p.pose === 3 && (j === 9 || j === 10)) [x, y] = [j === 9 ? -0.4 : 0.4, 1.45];
    if (j <= 4) x += sway * 1.5; // head moves a bit more
    p.pts[j][0] = p.x + (x + sway) * p.unit;
    p.pts[j][1] = p.y + (y + (j > 4 ? breathe : breathe * 0.5)) * p.unit;
  });
}

// ---------- you: bodyPose or a still figure ----------

function stillYou() {
  you.unit = Math.min(W, H) * 0.17;
  const cx = W / 2;
  const cy = H * 0.32;
  TEMPLATE.forEach(([x, y], j) => {
    you.target[j][0] = cx + x * you.unit;
    you.target[j][1] = cy + y * you.unit;
  });
  if (!you.has) you.pts.forEach((p, j) => ((p[0] = you.target[j][0]), (p[1] = you.target[j][1])));
  you.has = true;
}

const toScreen = makeMapper(video, () => ({ W, H }));
function onPoses(poses) {
  rate.tick();
  const k = poses[0]?.keypoints;
  if (!k) {
    state.conf = 0;
    return;
  }
  const ls = k[5];
  const rs = k[6];
  state.conf = (ls.confidence + rs.confidence) / 2;
  if (state.conf < 0.2) return;
  const [lx, ly] = toScreen(ls.x, ls.y);
  const [rx, ry] = toScreen(rs.x, rs.y);
  const unit = Math.max(30, Math.hypot(lx - rx, ly - ry));
  you.unit += (unit - you.unit) * 0.3;
  const mx = (lx + rx) / 2;
  const my = (ly + ry) / 2;
  // mirrored: the template's left side is the screen's left
  const flip = lx < rx ? 1 : -1;
  k.forEach((p, j) => {
    if (p.confidence > 0.3) {
      const [x, y] = toScreen(p.x, p.y);
      you.target[j][0] = x;
      you.target[j][1] = y;
    } else {
      // not seen (legs under the desk, a hand out of frame): guess it from the shoulders
      you.target[j][0] = mx + TEMPLATE[j][0] * flip * you.unit;
      you.target[j][1] = my + TEMPLATE[j][1] * you.unit;
    }
  });
  if (!you.has) you.pts.forEach((p, j) => ((p[0] = you.target[j][0]), (p[1] = you.target[j][1])));
  you.has = true;
}

let pose = null;
async function setInput(kind) {
  pose?.detectStop?.();
  hideNotice();
  state.input = kind;
  you.has = false;
  you.goodFor = 0;
  if (kind === 'mouse') {
    state.status = 'ready';
    stillYou();
    return;
  }
  try {
    if (!state.camera) {
      state.status = 'starting camera…';
      await startCamera(video, { onEnded: (err) => fallback(err.message) });
      state.camera = true;
    }
    if (!pose) {
      state.status = 'loading bodyPose…';
      const loaded = await loadBodyPose();
      pose = loaded.model;
      state.loadTime = loaded.loadTime;
    }
    if (state.input !== kind) return;
    pose.detectStart(video, safeCallback(onPoses, errors));
    state.status = 'ready';
  } catch (err) {
    fallback(err.code ? cameraMessage(err) : err.message);
  }
}
function fallback(message) {
  state.input = 'mouse';
  state.status = 'fallback';
  stillYou();
  showNotice(`${message} Showing a still figure instead.`, 'Try the camera again', () => setInput('body'));
}

function reset() {
  makeCrowd();
}

// ---------- draw ----------

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

let youLayer = null;
const owner = { val: null, fam: null, seed: null }; // per coarse cell: how much pattern, which colour family

function render(time, deltaMs) {
  const dt = Math.min(0.05, deltaMs / 1000);
  const t = time;
  if (state.input === 'mouse' && !you.has) stillYou();
  // you: fade in only after the tracking has been steady for a bit, fade out slowly when lost
  const good = state.input === 'mouse' ? you.has : you.has && state.conf >= params.minConf;
  you.goodFor = good ? you.goodFor + dt : 0;
  you.lostFor = good ? 0 : you.lostFor + dt;
  const youTarget = you.goodFor > 0.5 ? 1 : you.lostFor > 1.2 ? 0 : you.alpha;
  you.alpha += (youTarget - you.alpha) * Math.min(1, dt / Math.max(0.2, params.fadeIn) * 2.2);
  for (let j = 0; j < 17; j++) {
    you.pts[j][0] += (you.target[j][0] - you.pts[j][0]) * Math.min(1, dt * 10);
    you.pts[j][1] += (you.target[j][1] - you.pts[j][1]) * Math.min(1, dt * 10);
  }

  // crowd: drift, wrap around, fade in one by one
  for (const p of crowd) {
    p.x += p.vx * params.drift * dt;
    if (p.x < -p.unit * 2) p.x = W + p.unit * 2;
    if (p.x > W + p.unit * 2) p.x = -p.unit * 2;
    const on = scene.amount * (t > p.delay ? 1 : 0);
    p.alpha += (on - p.alpha) * Math.min(1, dt / Math.max(0.2, params.fadeIn) * 2.2);
    posePerson(p, t);
  }

  // people come and go: each slowly fades in and out on its own rhythm
  const figs = crowd
    .map((p) => {
      const cycle = 0.5 + 0.5 * Math.sin(t * 0.18 + p.phase * 2.3);
      return { p, a: p.alpha * (1 - params.comeGo * (1 - cycle * cycle * (3 - 2 * cycle))) };
    })
    .filter(({ a }) => a > 0.01)
    .map(({ p, a }) => ({ S: figureShapes(p.pts, p.unit), unit: p.unit, alpha: a, family: p.family, seed: p.phase }));

  // ---- 1. the field, on a coarse grid (2×2 dot cells): how much pattern, which family ----
  const s = params.cell;
  const G = 2;
  const gc = Math.ceil(cols / G);
  const gr = Math.ceil(rows / G);
  const gs = s * G;
  const n = gc * gr;
  if (!owner.val || owner.val.length !== n) {
    owner.val = new Float32Array(n);
    owner.fam = new Int8Array(n);
    owner.seed = new Float32Array(n);
  }
  owner.val.fill(0);
  owner.fam.fill(-1);

  if (params.patches > 0) {
    const thr = 1 - params.patches * 0.55;
    for (let r = 0; r < gr; r++) {
      for (let c = 0; c < gc; c++) {
        const px = c * gs;
        const py = r * gs;
        const nz = 0.5 + 0.5 * (Math.sin(px * 0.007 + t * 0.09) * Math.cos(py * 0.009 - t * 0.07) * 0.6 + Math.sin((px + py * 1.3) * 0.004 + t * 0.05) * 0.4) + wobble(px, py, t * 0.6) * 0.12;
        const v = (nz - thr) / 0.2;
        if (v <= 0.02) continue;
        const i = r * gc + c;
        owner.val[i] = Math.min(1, v) * scene.amount * 0.85;
        // patch family changes slowly across the screen
        const fz = Math.sin(px * 0.002 + 1.3) + Math.cos(py * 0.003 - t * 0.02);
        owner.fam[i] = fz > 0.6 ? 2 : fz > -0.2 ? 0 : 1;
        owner.seed[i] = 3.7;
      }
    }
  }

  figs.forEach((f) => {
    const [x0, y0, x1, y1] = f.S.box;
    const pad = f.unit * params.pattern * 0.6;
    const c0 = Math.max(0, Math.floor((x0 - pad) / gs));
    const c1 = Math.min(gc - 1, Math.ceil((x1 + pad) / gs));
    const r0 = Math.max(0, Math.floor((y0 - pad) / gs));
    const r1 = Math.min(gr - 1, Math.ceil((y1 + pad) / gs));
    const band = f.unit * 0.4;
    const warp = f.unit * params.pattern * 0.7;
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const px = c * gs + gs / 2;
        const py = r * gs + gs / 2;
        const wx = wobble(px * 0.6 + f.seed * 50, py * 0.6, t * 0.8) * warp;
        const wy = wobble(py * 0.6 + 31, px * 0.6 + f.seed * 50, t * 0.7) * warp;
        const d = figureDist(f.S, px + wx, py + wy);
        if (d > band) continue;
        // dense in the middle of the body, thinning out over the band around it
        const v = (d < 0 ? 0.65 + 0.35 * Math.min(1, -d / (f.unit * 0.3)) : 0.65 * (1 - d / band)) * f.alpha;
        const i = r * gc + c;
        if (v <= owner.val[i]) continue;
        owner.val[i] = v;
        owner.fam[i] = f.family;
        owner.seed[i] = f.seed;
      }
    }
  });

  // ---- 2. draw the dots: halftone squares, bigger and darker where the field is dense ----
  const dark = params.look === 'dark';
  ctx.fillStyle = dark ? '#0b0b0d' : '#fbfbfb';
  ctx.fillRect(0, 0, W, H);
  const fams = FAMILIES[dark ? 'dark' : 'light'];
  const paths = fams.map((f) => f.map(() => new Path2D()));
  const crawl = Math.floor(t * 6); // the dither crawls a little
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = Math.floor(r / G) * gc + Math.floor(c / G);
      const v = owner.val[i];
      if (v < 0.04) continue;
      const fam = owner.fam[i];
      const th = BAYER[((r + crawl) % 4) * 4 + ((c + (crawl >> 1)) % 4)];
      if (v < th * 0.85) continue;
      // blue areas get diagonal hatching in their middle tones
      if (fam === 0 && v > 0.25 && v < 0.75 && params.hatch > 0 && (c + r) % 3 === 0 && th < params.hatch) continue;
      const level = Math.min(4, Math.floor(v * 5));
      const size = s * (0.3 + level * 0.09); // small dots, white showing through, like the reference
      paths[fam][level].rect(c * s + (s - size) / 2, r * s + (s - size) / 2, size, size);
    }
  }
  fams.forEach((f, fi) => f.forEach((col, l) => {
    ctx.fillStyle = col;
    ctx.fill(paths[fi][l]);
  }));

  // ---- 3. solid blocks in some of the cores (tall rectangles with a vertical gradient) ----
  if (params.blocks > 0) {
    const BW = 3; // in coarse cells
    const BH = 6;
    const shift = Math.floor(t * 0.5);
    const blockSet = BLOCKS[dark ? 'dark' : 'light'];
    for (let by = 0; by < gr; by += BH) {
      for (let bx = 0; bx < gc; bx += BW) {
        const i = Math.min(gr - 1, by + (BH >> 1)) * gc + Math.min(gc - 1, bx + (BW >> 1));
        const v = owner.val[i];
        if (v < 0.75) continue;
        const h = Math.abs(Math.sin(bx * 12.9898 + by * 78.233 + owner.seed[i] * 3.1 + (shift % 3)) * 43758.5453) % 1;
        if (h > params.blocks) continue;
        const [top, bottom] = blockSet[Math.floor(((h * 997) % 1) * blockSet.length)];
        const x = bx * gs;
        const y = by * gs;
        const w = BW * gs;
        const hgt = BH * gs * (0.6 + ((h * 13) % 1) * 0.4);
        const g = ctx.createLinearGradient(0, y, 0, y + hgt);
        g.addColorStop(0, top);
        g.addColorStop(0.55, top);
        g.addColorStop(1, bottom);
        ctx.fillStyle = g;
        ctx.globalAlpha = Math.min(1, (v - 0.75) * 20) * scene.amount; // solid, with only a quick fade at the edge of a core
        ctx.fillRect(x, y, w, hgt);
      }
    }
    ctx.globalAlpha = 1;
  }

  // ---- 4. you: a plain dark silhouette, no dithering ----
  // drawn solid on its own layer first, then faded as a whole (no darker overlaps at the joints)
  if (you.has && you.alpha > 0.01) {
    const S = figureShapes(you.pts, you.unit);
    if (!youLayer || youLayer.width !== canvas.width || youLayer.height !== canvas.height) {
      youLayer = document.createElement('canvas');
      youLayer.width = canvas.width;
      youLayer.height = canvas.height;
    }
    const y = youLayer.getContext('2d');
    y.setTransform(1, 0, 0, 1, 0, 0);
    y.clearRect(0, 0, youLayer.width, youLayer.height);
    y.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
    y.strokeStyle = y.fillStyle = dark ? '#ecebe6' : '#121214';
    y.lineCap = 'round';
    for (const cp of S.caps) {
      y.lineWidth = cp[4] * 2;
      y.beginPath();
      y.moveTo(cp[0], cp[1]);
      y.lineTo(cp[2], cp[3]);
      y.stroke();
    }
    y.beginPath();
    y.arc(S.head[0], S.head[1], S.head[2], 0, Math.PI * 2);
    y.fill();
    ctx.globalAlpha = you.alpha * scene.amount;
    ctx.drawImage(youLayer, 0, 0, W, H);
    ctx.globalAlpha = 1;
  }

  if (params.debug) {
    ctx.strokeStyle = params.look === 'dark' ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 1;
    for (const f of figs) {
      ctx.beginPath();
      for (const cp of f.S.caps) {
        ctx.moveTo(cp[0], cp[1]);
        ctx.lineTo(cp[2], cp[3]);
      }
      ctx.stroke();
    }
  }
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
  mk('new crowd', reset);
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
  if (key === 'b') setInput('body');
  if (key === 'm') setInput('mouse');
  if (key === 'r') reset();
  if (key === 'p') panel.classList.toggle('hidden');
  if (key === 'v') video.classList.toggle('off');
  if (key === 'k') {
    params.debug = !params.debug;
    saveParams();
    buildPanel();
  }
});

const hud = createHud(
  document.getElementById('hud'),
  '10 · Crowd',
  `<kbd>B</kbd> bodyPose <kbd>M</kbd> still figure <kbd>R</kbd> new crowd<br>
   <kbd>P</kbd> panel <kbd>K</kbd> skeletons <kbd>V</kbd> camera<br>
   <kbd>Tab</kbd> hide`
);
const fps = new Fps();
function updateHud() {
  const isBody = state.input === 'body';
  hud.set('input', isBody ? 'bodyPose (MoveNet)' : 'still figure');
  hud.set('status', isBody && state.status === 'ready' && rate.value === 0 ? 'running, no results yet' : state.status);
  hud.set('load time', isBody ? (state.loadTime ? `${state.loadTime} ms` : '…') : '–');
  hud.set('detections/s', isBody ? rate.value : '–');
  hud.set('confidence', isBody ? state.conf.toFixed(2) : '–');
  hud.set('you', `${Math.round(you.alpha * 100)}% visible`);
  hud.set('people', crowd.length);
  hud.set('error', errors.last || 'none');
  hud.set('fps', fps.tick());
}

resize();
buildPanel();
gsap.ticker.add(render);
// everything fades in gently
gsap.to(scene, { amount: 1, duration: 2, ease: 'sine.inOut', delay: 0.3 });
setInput('body');
