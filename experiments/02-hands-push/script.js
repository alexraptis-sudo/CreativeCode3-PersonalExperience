// 02 · HANDS PUSH
// A field of small squares that you push away with your hands.
// Switch between three inputs to compare them:
//   H = ml5 handPose (21 points per hand, fingertips + palm)
//   B = ml5 bodyPose (MoveNet, wrists + elbows)
//   M = mouse (fallback when there is no camera)
//
// What to note for the consultation: load time, detections per second,
// how jittery it feels, and which one makes "pushing" feel physical.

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

const COLORS = { bg: '#0c0c10', rest: '#3a3a46', low: '#f4f1e8', mid: '#ffc94a', high: '#ff2a1f' };

// ---------- state ----------

const state = {
  input: 'hand', // 'hand' | 'body' | 'mouse'
  status: 'starting…',
  camera: false,
  force: 0, // animated in with GSAP, so the field "wakes up"
};

const models = { hand: null, body: null };
const loadTimes = { hand: null, body: null };
let latest = []; // most recent raw input points: { id, x, y, r, conf }
let latestAt = 0;
let detections = 0;
let detectionsPerSec = 0;
let avgConfidence = 0;

// ---------- canvas + particles ----------

let W = 0;
let H = 0;
const SPACING = 16;
let P = null; // particle arrays

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const cols = Math.ceil(W / SPACING);
  const rows = Math.ceil(H / SPACING);
  const n = cols * rows;
  P = {
    n,
    hx: new Float32Array(n), hy: new Float32Array(n), // home position
    x: new Float32Array(n), y: new Float32Array(n),
    vx: new Float32Array(n), vy: new Float32Array(n),
  };
  for (let i = 0; i < n; i++) {
    P.hx[i] = P.x[i] = (i % cols) * SPACING + SPACING / 2;
    P.hy[i] = P.y[i] = Math.floor(i / cols) * SPACING + SPACING / 2;
  }
}
window.addEventListener('resize', resize);
resize();

// ---------- converting camera coordinates to the screen ----------

// The video fills the screen like object-fit: cover, and is mirrored
function toScreen(px, py) {
  const fit = coverFit(video.videoWidth, video.videoHeight, W, H);
  return [W - (fit.x + px * fit.s), fit.y + py * fit.s];
}

// ---------- models ----------

function loadModel(kind) {
  return new Promise((resolve, reject) => {
    if (typeof window.ml5 === 'undefined') {
      reject(new Error('ml5 did not load (offline, or the CDN is blocked).'));
      return;
    }
    const started = performance.now();
    let settled = false;
    const timer = setTimeout(() => fail(new Error('Model took longer than 30s to load.')), 30000);
    // Without p5.js, ml5 returns a Promise; the real model arrives in the callback
    const done = (model) => {
      if (settled) return;
      if (typeof model?.detectStart !== 'function') {
        fail(new Error(`${kind} loaded, but no usable model was returned.`));
        return;
      }
      settled = true;
      clearTimeout(timer);
      loadTimes[kind] = Math.round(performance.now() - started);
      console.log(`[02] ${kind} model ready in ${loadTimes[kind]} ms`, model);
      resolve(model);
    };
    function fail(err) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      console.error(`[02] ${kind} model failed`, err);
      reject(err);
    }
    try {
      const result = kind === 'hand'
        ? ml5.handPose({ maxHands: 2, flipped: false }, done)
        : ml5.bodyPose('MoveNet', { flipped: false }, done);
      if (typeof result?.then === 'function') result.then(done, fail);
      else if (typeof result?.detectStart === 'function') result.ready?.then?.(() => done(result), fail);
    } catch (err) {
      fail(err);
    }
  });
}

// handPose keypoint indices: 0 wrist, 4/8/12/16/20 fingertips, 5/9/13/17 knuckles
const TIPS = [4, 8, 12, 16, 20];
function onHands(hands) {
  countDetection();
  const pts = [];
  let confSum = 0;
  hands.forEach((hand, h) => {
    const k = hand.keypoints;
    confSum += hand.confidence ?? 0;
    TIPS.forEach((i) => {
      const [x, y] = toScreen(k[i].x, k[i].y);
      pts.push({ id: `h${h}-${i}`, x, y, r: 70 });
    });
    // palm centre = average of wrist and knuckles
    const palm = [0, 5, 9, 13, 17].reduce((a, i) => [a[0] + k[i].x / 5, a[1] + k[i].y / 5], [0, 0]);
    const [x, y] = toScreen(palm[0], palm[1]);
    pts.push({ id: `h${h}-palm`, x, y, r: 130 });
  });
  avgConfidence = hands.length ? confSum / hands.length : 0;
  setLatest(pts);
}

// MoveNet keypoint indices: 7/8 elbows, 9/10 wrists
const BODY_POINTS = [
  { i: 9, r: 160 },  { i: 10, r: 160 },
  { i: 7, r: 90 }, { i: 8, r: 90 },
];
function onPoses(poses) {
  countDetection();
  const pts = [];
  let confSum = 0;
  let confCount = 0;
  poses.forEach((pose, p) => {
    BODY_POINTS.forEach(({ i, r }) => {
      const kp = pose.keypoints[i];
      confSum += kp.confidence;
      confCount++;
      if (kp.confidence < 0.25) return; // ignore guesses
      const [x, y] = toScreen(kp.x, kp.y);
      pts.push({ id: `b${p}-${i}`, x, y, r });
    });
  });
  avgConfidence = confCount ? confSum / confCount : 0;
  setLatest(pts);
}

// Errors inside ml5's detection loop are easy to miss, so catch and show them
let lastError = '';
let loggedFirstResult = false;
function safe(handler) {
  return (results) => {
    if (!loggedFirstResult) {
      loggedFirstResult = true;
      console.log('[02] first detection result', results);
    }
    try {
      handler(results ?? []);
    } catch (err) {
      reportError(err);
    }
  };
}
function reportError(err) {
  lastError = String(err?.message ?? err).slice(0, 60);
  console.error('[02]', err);
}
window.addEventListener('error', (e) => reportError(e.error ?? e.message));
window.addEventListener('unhandledrejection', (e) => reportError(e.reason));

function setLatest(pts) {
  latest = pts;
  latestAt = performance.now();
}

function countDetection() {
  detections++;
}
setInterval(() => {
  detectionsPerSec = detections;
  detections = 0;
}, 1000);

// ---------- switching input ----------

async function setInput(kind) {
  // stop whatever model was running
  models.hand?.detectStop?.();
  models.body?.detectStop?.();
  latest = [];
  hideNotice();
  state.input = kind;

  if (kind === 'mouse') {
    state.status = 'ready';
    return;
  }

  try {
    if (!state.camera) {
      state.status = 'starting camera…';
      await startCamera(video, { onEnded: (err) => fallbackToMouse(err.message) });
      state.camera = true;
    }
    if (!models[kind]) {
      state.status = `loading ${kind === 'hand' ? 'handPose' : 'bodyPose'}…`;
      models[kind] = await loadModel(kind);
    }
    if (state.input !== kind) return; // user switched while loading
    models[kind].detectStart(video, safe(kind === 'hand' ? onHands : onPoses));
    state.status = 'ready';
  } catch (err) {
    fallbackToMouse(err.code ? cameraMessage(err) : err.message);
  }
}

function fallbackToMouse(message) {
  state.input = 'mouse';
  state.status = 'fallback';
  showNotice(`${message} Switched to mouse.`, 'Try handPose again', () => setInput('hand'));
}

// ---------- mouse input ----------

let mouse = null;
window.addEventListener('pointermove', (e) => {
  mouse = { x: e.clientX, y: e.clientY };
});
window.addEventListener('pointerleave', () => {
  mouse = null;
});

window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if (key === 'h') setInput('hand');
  if (key === 'b') setInput('body');
  if (key === 'm') setInput('mouse');
  if (key === 'v') video.classList.toggle('off');
});

// ---------- smoothing ----------
// Raw detections jitter. Each point eases toward its newest position
// and fades out when it is no longer detected.

const smooth = new Map(); // id -> { x, y, r, alpha }

function updatePoints() {
  const now = performance.now();
  let current = latest;
  if (state.input === 'mouse') current = mouse ? [{ id: 'mouse', ...mouse, r: 140 }] : [];
  const fresh = state.input === 'mouse' || now - latestAt < 250;

  const seen = new Set();
  if (fresh) {
    for (const p of current) {
      seen.add(p.id);
      const s = smooth.get(p.id);
      if (!s) smooth.set(p.id, { x: p.x, y: p.y, r: p.r, alpha: 0 });
      else {
        s.x += (p.x - s.x) * 0.45;
        s.y += (p.y - s.y) * 0.45;
        s.r = p.r;
      }
    }
  }
  for (const [id, s] of smooth) {
    s.alpha += ((seen.has(id) ? 1 : 0) - s.alpha) * 0.2;
    if (!seen.has(id) && s.alpha < 0.02) smooth.delete(id);
  }
}

// ---------- loop ----------

const hud = createHud(
  document.getElementById('hud'),
  '02 · Hands push',
  `<kbd>H</kbd> handPose <kbd>B</kbd> bodyPose <kbd>M</kbd> mouse<br>
   <kbd>V</kbd> camera preview <kbd>Tab</kbd> hide`
);
const fps = new Fps();

function render() {
  updatePoints();
  const points = [...smooth.values()];

  // physics: pushed away from every point, pulled back home by a spring
  const { n, hx, hy, x, y, vx, vy } = P;
  for (let i = 0; i < n; i++) {
    let ax = (hx[i] - x[i]) * 0.04;
    let ay = (hy[i] - y[i]) * 0.04;
    for (const p of points) {
      const dx = x[i] - p.x;
      const dy = y[i] - p.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < p.r * p.r && d2 > 0.01) {
        const d = Math.sqrt(d2);
        const f = (1 - d / p.r) * 6 * p.alpha * state.force;
        ax += (dx / d) * f;
        ay += (dy / d) * f;
      }
    }
    vx[i] = (vx[i] + ax) * 0.86;
    vy[i] = (vy[i] + ay) * 0.86;
    x[i] += vx[i];
    y[i] += vy[i];
  }

  // draw: colour and size depend on how far a particle was pushed
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);
  const bins = { rest: new Path2D(), low: new Path2D(), mid: new Path2D(), high: new Path2D() };
  for (let i = 0; i < n; i++) {
    const disp = Math.abs(x[i] - hx[i]) + Math.abs(y[i] - hy[i]);
    const key = disp < 2 ? 'rest' : disp < 15 ? 'low' : disp < 40 ? 'mid' : 'high';
    const s = Math.min(9, 3 + disp * 0.08);
    bins[key].rect(x[i] - s / 2, y[i] - s / 2, s, s);
  }
  for (const key in bins) {
    ctx.fillStyle = COLORS[key];
    ctx.fill(bins[key]);
  }

  // show the input points (handy for comparing models; remove in the final piece)
  ctx.lineWidth = 1;
  for (const p of points) {
    ctx.strokeStyle = `rgba(255,255,255,${0.15 * p.alpha})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = `rgba(255,201,74,${p.alpha})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  const name = { hand: 'handPose', body: 'bodyPose (MoveNet)', mouse: 'mouse' }[state.input];
  // A more telling status: is the model running, and does it see anything?
  let status = state.status;
  if (state.input !== 'mouse' && status === 'ready') {
    if (detectionsPerSec === 0) status = 'running, no results yet';
    else if (latest.length === 0) status = `nothing in view (${state.input === 'hand' ? 'show your hands' : 'step back'})`;
    else status = 'tracking';
  }
  hud.set('input', name);
  hud.set('status', status);
  hud.set('camera', video.videoWidth ? `${video.videoWidth}×${video.videoHeight}` : 'off');
  hud.set('error', lastError || 'none');
  hud.set('load time', state.input === 'mouse' ? '–' : loadTimes[state.input] ? `${loadTimes[state.input]} ms` : '…');
  hud.set('detections/s', state.input === 'mouse' ? '–' : detectionsPerSec);
  hud.set('confidence', state.input === 'mouse' ? '–' : avgConfidence.toFixed(2));
  hud.set('points', points.length);
  hud.set('particles', n);
  hud.set('render fps', fps.tick());
}

gsap.ticker.add(render);
gsap.to(state, { force: 1, duration: 2, ease: 'power2.inOut', delay: 0.5 });
setInput('hand');
