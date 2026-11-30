// 09 · BREAK OUT
// You are inside a net of dots: your thoughts. Your hands are big shapes
// pressing into it from the inside.
//
// Where a hand meets the net, it grabs it. Push away from that point and the
// net stretches with you, but only so far: it lags behind your hand and
// trembles (resistance). Push past the breaking point and it starts to tear,
// faster the further past you push. Tearing relieves the tension (the net gives
// way), so holding still stops the tear: you have to keep pushing further.
// Tear enough of it and you break out.
//
//   B = bodyPose   M = mouse (press + drag = push)   R = reset
//   P = tweak panel   K = show hands/stretch (debug)   V = camera preview
//
// Every number that shapes the look and feel is in DEFAULTS below and in the
// panel. Tweaks are remembered in this browser; "copy settings" puts them on
// your clipboard so you can paste them into DEFAULTS.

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
  shape: 'square', // square | circle | char
  cell: 18, // grid spacing in px
  dotMin: 0.12, // dot size where nothing presses (share of a cell)
  dotMax: 1.05, // dot size inside a hand shape
  noise: 0.25, // restless wobble of the dots
  noiseSpeed: 0.6,
  handRadius: 8, // size of a hand shape, in cells
  give: 0.45, // how far the net stretches with you before it holds (in shoulder widths)
  tearAt: 0.55, // how far you have to push (from where you grabbed the net) before it tears
  settle: 0.6, // how fast tearing relieves the tension (per second): higher = shorter tears per push
  tremble: 3, // how much the net shakes under tension (px)
  tearGrow: 420, // tear speed (px/s) when pushing well past the breaking point
  heal: 10, // px per second a tear closes when nobody tears it (0 = never)
  breakAt: 0.4, // share of the field torn open → you break out
  fg: '#d9d7d0',
  accent: '#ff2a1f',
  bg: '#000000',
  debug: false,
};

const PANEL = [
  { group: 'look' },
  { key: 'shape', label: 'shape', options: ['square', 'circle', 'char'] },
  { key: 'cell', label: 'grid spacing', min: 8, max: 40, step: 1, rebuild: true },
  { key: 'dotMin', label: 'dot size (idle)', min: 0, max: 0.6, step: 0.01 },
  { key: 'dotMax', label: 'dot size (hand)', min: 0.3, max: 1.5, step: 0.01 },
  { key: 'noise', label: 'noise', min: 0, max: 1, step: 0.01 },
  { key: 'noiseSpeed', label: 'noise speed', min: 0, max: 3, step: 0.05 },
  { key: 'fg', label: 'dots', color: true },
  { key: 'accent', label: 'accent (tension, tears)', color: true },
  { key: 'bg', label: 'background', color: true },
  { group: 'hands + net' },
  { key: 'handRadius', label: 'hand size (cells)', min: 2, max: 20, step: 0.5 },
  { key: 'give', label: 'net give (stretch before it holds)', min: 0.05, max: 1.5, step: 0.01 },
  { key: 'tearAt', label: 'breaking point (push distance)', min: 0.1, max: 1.5, step: 0.01 },
  { key: 'settle', label: 'tension relief while tearing /s', min: 0, max: 2, step: 0.05 },
  { key: 'tremble', label: 'tension tremble (px)', min: 0, max: 10, step: 0.5 },
  { group: 'breaking out' },
  { key: 'tearGrow', label: 'tear speed px/s', min: 0, max: 600, step: 5 },
  { key: 'heal', label: 'tear healing px/s', min: 0, max: 300, step: 5 },
  { key: 'breakAt', label: 'break out at (torn share)', min: 0.05, max: 0.9, step: 0.01 },
  { key: 'debug', label: 'show hands / stretch', toggle: true },
];

const STORAGE_KEY = 'break-out-settings-v2';
const params = { ...DEFAULTS };
try {
  Object.assign(params, JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'));
} catch {
  // storage not available: just use the defaults
}
function saveParams() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(params));
  } catch {
    // not saved, but everything still works
  }
}

// words used when the shape is 'char'
const THOUGHTS = 'they hate me · what if · you too · short answer · they want to leave · why did i say that · they are not listening · it was weird · ';

// ---------- state ----------

const state = {
  input: 'body',
  status: 'starting…',
  camera: false,
  loadTime: null,
  shoulderConf: 0,
  unit: 200, // one "shoulder width" in px: all push distances are measured in this
  torn: 0,
  broken: false,
};

// Each hand: where it is (x, y), where it grabbed the net (ax, ay),
// and the visible bulge of the net (bx, by), which lags behind when stretched.
const hands = [0, 1].map(() => ({
  x: 0, y: 0, tx: 0, ty: 0, seen: 0, active: 0,
  contact: false, ax: 0, ay: 0, bx: 0, by: 0,
  stretch: 0, // push distance from the grab point, in shoulder widths
  tension: 0, // 0..1, how close to the breaking point
  tearing: false,
}));
let tears = []; // { x, y, r }
const burst = { x: 0, y: 0, r: 0 }; // the final break-out tear

// ---------- canvas + grid ----------

let W = 0;
let H = 0;
let G = null;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  buildGrid();
}

function buildGrid() {
  const s = params.cell;
  const cols = Math.ceil(W / s) + 1;
  const rows = Math.ceil(H / s) + 1;
  const n = cols * rows;
  G = {
    n, cols, rows,
    hx: new Float32Array(n), hy: new Float32Array(n), // home position
    ox: new Float32Array(n), oy: new Float32Array(n), // net offset (smoothed)
    torn: new Uint8Array(n), // 1 = flying away
    fx: new Float32Array(n), fy: new Float32Array(n), // flying offset
    vx: new Float32Array(n), vy: new Float32Array(n), // flying velocity
    life: new Float32Array(n), // 1 = fully there, 0 = gone
    char: new Array(n),
  };
  for (let i = 0; i < n; i++) {
    G.hx[i] = (i % cols) * s;
    G.hy[i] = Math.floor(i / cols) * s;
    G.life[i] = 1;
    G.char[i] = THOUGHTS[i % THOUGHTS.length];
  }
}
window.addEventListener('resize', resize);
resize();

const toScreen = makeMapper(video, () => ({ W, H }));

// ---------- bodyPose: only the wrists are used ----------

function onPoses(poses) {
  rate.tick();
  const k = poses[0]?.keypoints;
  if (!k) {
    state.shoulderConf = 0;
    hands.forEach((h) => (h.seen = 0));
    return;
  }
  const ls = k[KP.leftShoulder];
  const rs = k[KP.rightShoulder];
  state.shoulderConf = (ls.confidence + rs.confidence) / 2;
  // shoulder width = the unit for push distances, so it works near or far from the camera
  if (ls.confidence > 0.3 && rs.confidence > 0.3) {
    const [lx, ly] = toScreen(ls.x, ls.y);
    const [rx, ry] = toScreen(rs.x, rs.y);
    const sw = Math.max(40, Math.hypot(lx - rx, ly - ry));
    state.unit += (sw - state.unit) * 0.2;
  }
  [KP.leftWrist, KP.rightWrist].forEach((id, i) => {
    const wrist = k[id];
    const h = hands[i];
    if (wrist.confidence < 0.2) {
      h.seen = 0;
      return;
    }
    const [x, y] = toScreen(wrist.x, wrist.y);
    h.tx = x;
    h.ty = y;
    h.seen = 1;
  });
}

// ---------- mouse: press = grab the net, drag = push ----------

let mouseDown = false;
let mouseIn = false;
window.addEventListener('pointermove', (e) => {
  mouseIn = true;
  if (state.input !== 'mouse') return;
  hands[0].tx = e.clientX;
  hands[0].ty = e.clientY;
});
window.addEventListener('pointerleave', () => (mouseIn = false));
canvas.addEventListener('pointerdown', (e) => {
  mouseDown = true;
  if (state.input === 'mouse') {
    hands[0].tx = hands[0].x = e.clientX;
    hands[0].ty = hands[0].y = e.clientY;
    hands[0].contact = false; // grab fresh where you pressed
  }
});
window.addEventListener('pointerup', () => (mouseDown = false));

// ---------- input switching ----------

let pose = null;
async function setInput(kind) {
  pose?.detectStop?.();
  hideNotice();
  state.input = kind;
  hands.forEach((h) => Object.assign(h, { seen: 0, contact: false }));
  if (kind === 'mouse') {
    state.status = 'ready';
    state.unit = Math.min(W, H) * 0.3;
    return;
  }
  try {
    if (!state.camera) {
      state.status = 'starting camera…';
      await startCamera(video, { onEnded: (err) => fallbackToMouse(err.message) });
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
    fallbackToMouse(err.code ? cameraMessage(err) : err.message);
  }
}

function fallbackToMouse(message) {
  state.input = 'mouse';
  state.status = 'fallback';
  state.unit = Math.min(W, H) * 0.3;
  showNotice(`${message} Switched to mouse: press and drag to push.`, 'Try bodyPose again', () => setInput('body'));
}

// ---------- the net: stretch, resistance, tearing ----------

const MAX_TEARS = 16;

function updateHands(dt) {
  if (state.input === 'mouse') {
    hands[0].seen = mouseIn && mouseDown ? 1 : 0;
    hands[1].seen = 0;
  }
  const unit = state.unit;

  for (const h of hands) {
    h.active += ((h.seen ? 1 : 0) - h.active) * Math.min(1, dt * 8);
    h.x += (h.tx - h.x) * Math.min(1, dt * 14);
    h.y += (h.ty - h.y) * Math.min(1, dt * 14);

    if (!h.seen || state.broken) {
      // hand gone: the net lets go and springs back
      h.contact = false;
      h.stretch = 0;
      h.tension = Math.max(0, h.tension - dt * 3);
      h.tearing = false;
      continue;
    }
    if (!h.contact) {
      // first touch: the hand grabs the net where it is
      h.contact = true;
      h.ax = h.bx = h.x;
      h.ay = h.by = h.y;
    }

    // how far the hand pushed away from where it grabbed the net
    const dx = h.x - h.ax;
    const dy = h.y - h.ay;
    const d = Math.hypot(dx, dy);
    h.stretch = d / unit;

    // RESISTANCE: the net only follows up to `give`, then lags behind the hand
    const giveNow = params.give * Math.tanh(h.stretch / params.give);
    const k = d > 0.001 ? (giveNow * unit) / d : 0;
    const tbx = h.ax + dx * k;
    const tby = h.ay + dy * k;
    h.bx += (tbx - h.bx) * Math.min(1, dt * 10);
    h.by += (tby - h.by) * Math.min(1, dt * 10);
    h.tension = Math.min(1, h.stretch / params.tearAt);

    // TEARING: only while pushing past the breaking point, faster the further past
    const over = h.stretch - params.tearAt;
    h.tearing = over > 0;
    if (h.tearing) {
      const speed = params.tearGrow * Math.min(2, over / params.tearAt);
      const handR = params.handRadius * params.cell;
      let near = null;
      for (const t of tears) if (Math.hypot(t.x - h.bx, t.y - h.by) < t.r + handR * 0.4) near = t;
      if (near) near.r += speed * dt * Math.min(1, (params.cell * 12) / near.r);
      else if (tears.length < MAX_TEARS) tears.push({ x: h.bx, y: h.by, r: params.cell });
    }

    // tearing relieves the tension: the net gives way around the hand, so the
    // push distance shrinks back to the breaking point and you have to push further.
    // Without tearing it only creeps very slowly (so a drifting hand doesn't tear by itself).
    const rate = h.tearing ? params.settle : params.settle * 0.15;
    h.ax += (h.x - h.ax) * Math.min(1, rate * dt);
    h.ay += (h.y - h.ay) * Math.min(1, rate * dt);
  }

  // tears close when nobody tears them
  if (!state.broken && params.heal > 0 && !hands.some((h) => h.tearing)) {
    for (const t of tears) t.r -= params.heal * dt;
    tears = tears.filter((t) => t.r > 0);
  }
}

function breakOut() {
  state.broken = true;
  const big = tears.reduce((a, b) => (b.r > (a?.r ?? 0) ? b : a), null);
  burst.x = big ? big.x : W / 2;
  burst.y = big ? big.y : H / 2;
  burst.r = big ? big.r : 0;
  gsap.to(burst, { r: Math.hypot(W, H) * 1.1, duration: 1.8, ease: 'power2.in' });
  gsap.to('#message', { opacity: 1, duration: 1.6, delay: 1.6, ease: 'sine.out' });
  console.log('[09] broke out');
}

function reset() {
  gsap.killTweensOf(burst);
  gsap.killTweensOf('#message');
  gsap.set('#message', { opacity: 0 });
  burst.r = 0;
  tears = [];
  state.broken = false;
  hands.forEach((h) => Object.assign(h, { contact: false, stretch: 0, tension: 0, tearing: false }));
  buildGrid();
}

// ---------- field: update + draw ----------

const smoothstep = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

function inTear(x, y) {
  if (state.broken && Math.hypot(x - burst.x, y - burst.y) < burst.r) return true;
  for (const t of tears) {
    const dx = x - t.x;
    const dy = y - t.y;
    if (dx * dx + dy * dy < t.r * t.r) return true;
  }
  return false;
}

function render(time, deltaMs) {
  const dt = Math.min(0.05, deltaMs / 1000);
  const t = time;
  updateHands(dt);

  const s = params.cell;
  const handR = params.handRadius * s;
  const netR = handR * 2.2; // how far around a hand the net gets dragged along
  const activeHands = hands.filter((h) => h.active > 0.02);

  const dim = new Path2D();
  const main = new Path2D();
  const hot = new Path2D();
  const flying = new Path2D();
  const charsDim = [];
  const charsMain = [];
  const charsHot = [];
  let tornCount = 0;

  for (let i = 0; i < G.n; i++) {
    const hx = G.hx[i];
    const hy = G.hy[i];
    const torn = inTear(hx, hy);
    if (torn) tornCount++;

    // a dot inside a tear breaks loose and flies away from the tear
    if (torn && !G.torn[i]) {
      G.torn[i] = 1;
      const src = state.broken ? burst : tears.find((tt) => Math.hypot(hx - tt.x, hy - tt.y) < tt.r) ?? burst;
      const a = Math.atan2(hy - src.y, hx - src.x) + (Math.random() - 0.5) * 0.8;
      const sp = 250 + Math.random() * 450;
      G.vx[i] = Math.cos(a) * sp;
      G.vy[i] = Math.sin(a) * sp;
      G.fx[i] = G.ox[i];
      G.fy[i] = G.oy[i];
    }

    if (G.torn[i]) {
      G.fx[i] += G.vx[i] * dt;
      G.fy[i] += G.vy[i] * dt;
      G.vx[i] *= 0.985;
      G.vy[i] *= 0.985;
      G.life[i] = Math.max(0, G.life[i] - dt * 1.4);
      if (G.life[i] > 0) {
        const size = s * 0.45 * G.life[i];
        flying.rect(hx + G.fx[i] - size / 2, hy + G.fy[i] - size / 2, size, size);
      } else if (!torn) {
        G.torn[i] = 0; // the tear closed over this spot: the thought comes back
        G.ox[i] = G.oy[i] = 0;
      }
      continue;
    }
    if (G.life[i] < 1) G.life[i] = Math.min(1, G.life[i] + dt * 1.5);

    // the net: dots inside a hand shape grow; dots around it are dragged along with the bulge
    let press = 0;
    let tx = 0;
    let ty = 0;
    let stress = 0;
    for (const h of activeHands) {
      const ddx = hx - h.bx;
      const ddy = hy - h.by;
      const d = Math.hypot(ddx, ddy);
      if (d > netR) continue;
      press = Math.max(press, smoothstep(1 - d / handR) * h.active);
      const fall = smoothstep(1 - d / netR) * h.active;
      // dragged in the direction of the push (bulge minus grab point)
      tx += (h.bx - h.ax) * fall;
      ty += (h.by - h.ay) * fall;
      // and squeezed sideways out of the hand's way
      if (d > 0.01 && d < handR) {
        const side = (1 - d / handR) * s * 0.8 * h.active;
        tx += (ddx / d) * side;
        ty += (ddy / d) * side;
      }
      stress = Math.max(stress, fall * h.tension);
    }
    // tension: the stretched net trembles
    if (stress > 0.3 && params.tremble) {
      const shake = params.tremble * (stress - 0.3) / 0.7;
      tx += (Math.random() - 0.5) * 2 * shake;
      ty += (Math.random() - 0.5) * 2 * shake;
    }
    G.ox[i] += (tx - G.ox[i]) * Math.min(1, dt * 12);
    G.oy[i] += (ty - G.oy[i]) * Math.min(1, dt * 12);

    // restless noise: overlapping slow waves, a cheap stand-in for real noise
    const n = params.noise
      ? (Math.sin(hx * 0.031 + t * params.noiseSpeed) * Math.cos(hy * 0.027 - t * params.noiseSpeed * 1.3) +
          Math.sin((hx + hy) * 0.013 + t * params.noiseSpeed * 0.7)) * 0.5 * params.noise
      : 0;

    const amount = Math.max(0, Math.min(1, press + stress * 0.35 + n * 0.35));
    const size = s * (params.dotMin + (params.dotMax - params.dotMin) * amount) * G.life[i];
    if (size < 0.4) continue;
    const x = hx + G.ox[i];
    const y = hy + G.oy[i];
    const bucket = stress > 0.55 ? 'hot' : amount > 0.18 ? 'main' : 'dim';

    if (params.shape === 'char') {
      const list = bucket === 'hot' ? charsHot : bucket === 'main' ? charsMain : charsDim;
      list.push(i, x, y, size);
    } else {
      const path = bucket === 'hot' ? hot : bucket === 'main' ? main : dim;
      if (params.shape === 'circle') {
        path.moveTo(x + size / 2, y);
        path.arc(x, y, size / 2, 0, Math.PI * 2);
      } else {
        path.rect(x - size / 2, y - size / 2, size, size);
      }
    }
  }
  state.torn = tornCount / G.n;
  if (!state.broken && state.torn >= params.breakAt) breakOut();

  // draw
  ctx.fillStyle = params.bg;
  ctx.fillRect(0, 0, W, H);
  if (params.shape === 'char') {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const drawChars = (list, color, alpha) => {
      ctx.fillStyle = color;
      ctx.globalAlpha = alpha;
      for (let j = 0; j < list.length; j += 4) {
        const fs = Math.max(6, list[j + 3] * 1.15);
        ctx.font = `600 ${fs.toFixed(0)}px ui-monospace, Menlo, monospace`;
        ctx.fillText(G.char[list[j]], list[j + 1], list[j + 2]);
      }
      ctx.globalAlpha = 1;
    };
    drawChars(charsDim, params.fg, 0.35);
    drawChars(charsMain, params.fg, 1);
    drawChars(charsHot, params.accent, 1);
  } else {
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = params.fg;
    ctx.fill(dim);
    ctx.globalAlpha = 1;
    ctx.fill(main);
    ctx.fillStyle = params.accent;
    ctx.fill(hot);
  }
  ctx.fillStyle = params.accent;
  ctx.globalAlpha = 0.8;
  ctx.fill(flying);
  ctx.globalAlpha = 1;

  if (params.debug) drawDebug(handR);
  updateHud();
}

function drawDebug(handR) {
  ctx.lineWidth = 1;
  for (const t of tears) {
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath();
    ctx.arc(t.x, t.y, Math.max(0, t.r), 0, Math.PI * 2);
    ctx.stroke();
  }
  for (const h of hands) {
    if (h.active < 0.05 || !h.contact) continue;
    // grab point → bulge → real hand
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(h.ax, h.ay);
    ctx.lineTo(h.x, h.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillRect(h.ax - 3, h.ay - 3, 6, 6); // grab point
    ctx.strokeStyle = `rgba(255,255,255,${0.4 * h.active})`;
    ctx.beginPath();
    ctx.arc(h.bx, h.by, handR, 0, Math.PI * 2); // the hand shape on the net
    ctx.stroke();
    ctx.strokeStyle = params.accent;
    ctx.beginPath();
    ctx.arc(h.x, h.y, 6, 0, Math.PI * 2); // where the hand really is
    ctx.stroke();
    // tension ring: full = breaking point
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(h.bx, h.by, handR + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * h.tension);
    ctx.stroke();
    ctx.lineWidth = 1;
  }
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
      if (item.rebuild) buildGrid();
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
  mk('reset field', reset);
  mk('copy settings', async () => {
    const text = JSON.stringify(params, null, 2);
    console.log('[09] settings', text);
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
    buildGrid();
    buildPanel();
  });
  panel.append(buttons);
}
buildPanel();

// ---------- keys + panel ----------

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
  '09 · Break out (v2, bodyPose)',
  `<kbd>B</kbd> bodyPose <kbd>M</kbd> mouse (press + drag = push)<br>
   <kbd>R</kbd> reset <kbd>P</kbd> panel <kbd>K</kbd> debug <kbd>V</kbd> camera<br>
   <kbd>Tab</kbd> hide`
);
const fps = new Fps();

function updateHud() {
  const isBody = state.input === 'body';
  let status = state.status;
  if (isBody && status === 'ready') {
    if (rate.value === 0) status = 'running, no results yet';
    else if (!hands.some((h) => h.seen)) status = 'raise your hands';
    else status = hands.some((h) => h.tearing) ? 'tearing' : hands.some((h) => h.tension > 0.5) ? 'pushing' : 'touching the net';
  }
  const handRow = (h) =>
    h.seen ? `push ${h.stretch.toFixed(2)} / ${params.tearAt.toFixed(2)}${h.tearing ? ' · TEARING' : ''}` : 'not visible';
  hud.set('input', isBody ? 'bodyPose (MoveNet)' : 'mouse');
  hud.set('status', status);
  hud.set('load time', isBody ? (state.loadTime ? `${state.loadTime} ms` : '…') : '–');
  hud.set('detections/s', isBody ? rate.value : '–');
  hud.set('shoulder width', `${Math.round(state.unit)} px`);
  hud.set('left hand', handRow(hands[0]));
  hud.set('right hand', isBody ? handRow(hands[1]) : '–');
  hud.set('tears', tears.length);
  hud.set('torn', `${Math.round(state.torn * 100)}% / ${Math.round(params.breakAt * 100)}%`);
  hud.set('broken out', state.broken ? 'yes (R to reset)' : 'no');
  hud.set('dots', G.n);
  hud.set('error', errors.last || 'none');
  hud.set('fps', fps.tick());
}

gsap.ticker.add(render);
setInput('body');
