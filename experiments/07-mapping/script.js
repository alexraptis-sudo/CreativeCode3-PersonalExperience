// 07 · MAPPING: ML SIGNALS → ANIMATION PARAMETERS
// bodyPose gives keypoints. We turn them into three meaningful signals and let
// each one drive a GSAP timeline (the timeline's progress = the signal):
//
//   closeness  = shoulder width / video width   (leaning in)  → MorphSVG: rough figure becomes soft
//   openness   = distance between wrists / shoulder width      → SplitText: foggy thought becomes clear
//   breath     = wrist height above/below shoulders            → DrawSVG: breathing ring fills
//
// Every signal goes through the same pipeline:
//   raw value → normalise with a calibrated range (0–1) → clamp → smooth → timeline.progress
//
// The breath signal is an arm-raise gesture for now. Once the breath model
// is trained, its output can replace `breath` without changing anything else.
//
// What to test: do the mappings feel connected to your body? Is the smoothing too
// slow or too jumpy ([ / ])? Do the ranges fit you (C / N to calibrate)?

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

// ===================== helpers: figure =====================
// Figure shapes (head + shoulders).
// ROUGH: spiky head, jagged shoulders. SOFT: round head, smooth shoulders.
// Replace these with your own SVG path data (from Figma / Illustrator) later.

const HEAD = { x: 200, y: 150, r: 70 };

const SOFT = [
  `M200,80 C239,80 270,111 270,150 C270,189 239,220 200,220 C161,220 130,189 130,150 C130,111 161,80 200,80 Z`,
  `M200,268 C282,268 345,330 350,480 L50,480 C55,330 118,268 200,268 Z`,
].join(' ');

function seeded(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

function roughShape() {
  const rand = seeded(7);
  const head = [];
  const n = 26;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    const r = HEAD.r * (i % 2 ? 0.72 + rand() * 0.15 : 1.12 + rand() * 0.3);
    head.push(`${(HEAD.x + Math.cos(a) * r).toFixed(1)},${(HEAD.y + Math.sin(a) * r).toFixed(1)}`);
  }
  const body = [];
  const m = 22;
  for (let i = 0; i <= m; i++) {
    const t = i / m;
    const x = 40 + t * 320;
    const curve = 480 - Math.sin(t * Math.PI) * 215;
    const y = curve + (i % 2 ? 18 + rand() * 22 : -10 - rand() * 26);
    body.push(`${x.toFixed(1)},${Math.min(480, y).toFixed(1)}`);
  }
  return `M${head.join(' L')} Z M${body.join(' L')} L360,480 L40,480 Z`;
}

const ROUGH = roughShape();

// ===================== demo =====================


gsap.registerPlugin(MorphSVGPlugin, DrawSVGPlugin, SplitText);

const video = document.getElementById('video');
const errors = errorCatcher();
const rate = new RateCounter();

// ---------- signals ----------

class Signal {
  constructor(name, min, max) {
    this.name = name;
    this.defaults = [min, max];
    this.min = min; // raw value that maps to 0
    this.max = max; // raw value that maps to 1
    this.raw = null;
    this.norm = 0;
    this.value = 0; // smoothed, this is what drives the animation
  }
  update(raw) {
    this.raw = raw;
    this.norm = gsap.utils.clamp(0, 1, (raw - this.min) / (this.max - this.min || 1));
  }
  smooth(amount) {
    this.value += (this.norm - this.value) * amount;
  }
  reset() {
    [this.min, this.max] = this.defaults;
  }
}

const signals = {
  closeness: new Signal('closeness', 0.18, 0.42),
  openness: new Signal('openness', 1.1, 3.0),
  breath: new Signal('breath', -1.6, 0.4),
};

const state = {
  input: 'body',
  status: 'starting…',
  camera: false,
  smoothing: 0.12, // 0 = frozen, 1 = no smoothing
  shoulderConf: 0,
  wristConf: 0,
  loadTime: null,
  mouseBreath: false,
};

// ---------- animations (all paused: progress is set by the signals) ----------

const figure = document.getElementById('figure');
document.getElementById('figure-soft').setAttribute('d', SOFT);
figure.setAttribute('d', ROUGH);

const figureTl = gsap
  .timeline({ paused: true })
  .to(figure, { morphSVG: { shape: '#figure-soft' }, fill: '#f2c9a8', duration: 1, ease: 'none' })
  .fromTo('#figure-svg', { scale: 0.75, filter: 'blur(1.5px)' }, { scale: 1, filter: 'blur(0px)', duration: 1, ease: 'none' }, 0);

const split = SplitText.create('#thought', { type: 'words,chars', charsClass: 'char' });
const r = gsap.utils.random;
const thoughtTl = gsap.timeline({ paused: true }).fromTo(
  split.chars,
  {
    // function values are evaluated once, so each letter keeps its own "fog" position
    x: () => r(-40, 40),
    y: () => r(-30, 30),
    rotation: () => r(-30, 30),
    opacity: () => r(0.05, 0.35),
    filter: () => `blur(${r(2, 6)}px)`,
  },
  { x: 0, y: 0, rotation: 0, opacity: 1, filter: 'blur(0px)', duration: 1, ease: 'none', stagger: { amount: 0.4, from: 'random' } }
);

const ringTl = gsap
  .timeline({ paused: true })
  .fromTo('#ring', { drawSVG: '0% 0%' }, { drawSVG: '0% 100%', duration: 1, ease: 'none' })
  .fromTo('#core', { scale: 0.6, opacity: 0.1, transformOrigin: '50% 50%' }, { scale: 1, opacity: 0.3, duration: 1, ease: 'none' }, 0);

// quickTo: one reusable tween per timeline, retargeted every frame
const drive = {
  closeness: gsap.quickTo(figureTl, 'progress', { duration: 0.4, ease: 'power1.out' }),
  openness: gsap.quickTo(thoughtTl, 'progress', { duration: 0.4, ease: 'power1.out' }),
  breath: gsap.quickTo(ringTl, 'progress', { duration: 0.4, ease: 'power1.out' }),
};

// ---------- bodyPose → raw signals ----------

function onPoses(poses) {
  rate.tick();
  const k = poses[0]?.keypoints;
  if (!k) {
    state.shoulderConf = state.wristConf = 0;
    return;
  }
  const ls = k[KP.leftShoulder];
  const rs = k[KP.rightShoulder];
  const lw = k[KP.leftWrist];
  const rw = k[KP.rightWrist];
  state.shoulderConf = (ls.confidence + rs.confidence) / 2;
  state.wristConf = (lw.confidence + rw.confidence) / 2;

  // without shoulders there is no reference: keep the last values (no jumps)
  if (ls.confidence < 0.3 || rs.confidence < 0.3) return;
  const shoulderW = Math.hypot(ls.x - rs.x, ls.y - rs.y);
  if (shoulderW < 10) return;

  signals.closeness.update(shoulderW / video.videoWidth);

  if (lw.confidence > 0.2 && rw.confidence > 0.2) {
    signals.openness.update(Math.abs(lw.x - rw.x) / shoulderW);
    const shoulderY = (ls.y + rs.y) / 2;
    const wristY = (lw.y + rw.y) / 2;
    signals.breath.update((shoulderY - wristY) / shoulderW); // positive = hands above shoulders
  }
}

// ---------- mouse fallback ----------

let mouseBreathRaw = signals.breath.min;
window.addEventListener('pointermove', (e) => {
  if (state.input !== 'mouse') return;
  const { closeness, openness } = signals;
  closeness.update(closeness.min + (e.clientX / innerWidth) * (closeness.max - closeness.min));
  openness.update(openness.min + (1 - e.clientY / innerHeight) * (openness.max - openness.min));
});
window.addEventListener('pointerdown', () => (state.mouseBreath = true));
window.addEventListener('pointerup', () => (state.mouseBreath = false));

// ---------- input switching ----------

let pose = null;
async function setInput(kind) {
  pose?.detectStop?.();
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
  showNotice(`${message} Switched to mouse: x = closeness, y = openness, hold click/space = breath.`, 'Try bodyPose again', () => setInput('body'));
}

// ---------- keys ----------

window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if (key === 'b') setInput('body');
  if (key === 'm') setInput('mouse');
  if (key === 'v') video.classList.toggle('off');
  if (key === ' ') {
    e.preventDefault();
    state.mouseBreath = true;
  }
  // calibration: stand where you normally stand (C) / lean in (N)
  if (key === 'c' && signals.closeness.raw !== null) signals.closeness.min = signals.closeness.raw;
  if (key === 'n' && signals.closeness.raw !== null) signals.closeness.max = signals.closeness.raw;
  if (key === '0') Object.values(signals).forEach((s) => s.reset());
  if (key === '[') state.smoothing = Math.max(0.02, +(state.smoothing - 0.02).toFixed(2));
  if (key === ']') state.smoothing = Math.min(1, +(state.smoothing + 0.02).toFixed(2));
});
window.addEventListener('keyup', (e) => {
  if (e.key === ' ') state.mouseBreath = false;
});

// ---------- loop ----------

const hud = createHud(
  document.getElementById('hud'),
  '07 · Mapping',
  `<kbd>B</kbd> bodyPose <kbd>M</kbd> mouse <kbd>V</kbd> preview<br>
   <kbd>C</kbd> set "far" (normal distance) <kbd>N</kbd> set "near"<br>
   <kbd>0</kbd> reset calibration <kbd>[</kbd> <kbd>]</kbd> smoothing<br>
   mouse: x closeness · y openness · hold <kbd>Space</kbd> breath<br>
   meters: white line = raw, bar = smoothed`
);
const fps = new Fps();
const meters = Object.fromEntries(
  Object.keys(signals).map((n) => [n, { fill: document.getElementById(`m-${n}`), raw: document.getElementById(`m-${n}-raw`) }])
);

gsap.ticker.add(() => {
  // mouse/space breath: ramps up while held, down when released (~3 s)
  if (state.input === 'mouse') {
    const b = signals.breath;
    mouseBreathRaw += ((state.mouseBreath ? b.max : b.min) - mouseBreathRaw) * 0.02;
    b.update(mouseBreathRaw);
  }

  for (const [name, s] of Object.entries(signals)) {
    s.smooth(state.smoothing);
    drive[name](s.value);
    meters[name].fill.style.transform = `scaleX(${s.value})`;
    meters[name].raw.style.left = `${s.norm * 100}%`;
  }

  const isBody = state.input === 'body';
  let status = state.status;
  if (isBody && status === 'ready') {
    if (rate.value === 0) status = 'running, no results yet';
    else if (state.shoulderConf < 0.3) status = 'shoulders not visible, step back';
    else if (state.wristConf < 0.2) status = 'hands not visible';
    else status = 'tracking';
  }
  const fmt = (s) => (s.raw === null ? '–' : `${s.raw.toFixed(3)} → ${s.norm.toFixed(2)} → ${s.value.toFixed(2)}`);
  hud.set('input', isBody ? 'bodyPose (MoveNet)' : 'mouse');
  hud.set('status', status);
  hud.set('load time', isBody ? (state.loadTime ? `${state.loadTime} ms` : '…') : '–');
  hud.set('detections/s', isBody ? rate.value : '–');
  hud.set('confidence', isBody ? `shoulders ${state.shoulderConf.toFixed(2)} · wrists ${state.wristConf.toFixed(2)}` : '–');
  hud.set('closeness', fmt(signals.closeness));
  hud.set('openness', fmt(signals.openness));
  hud.set('breath', fmt(signals.breath));
  hud.set('closeness range', `${signals.closeness.min.toFixed(3)} – ${signals.closeness.max.toFixed(3)}`);
  hud.set('smoothing', state.smoothing);
  hud.set('morph · split · ring', `${Math.round(figureTl.progress() * 100)}% · ${Math.round(thoughtTl.progress() * 100)}% · ${Math.round(ringTl.progress() * 100)}%`);
  hud.set('error', errors.last || 'none');
  hud.set('fps', fps.tick());
});

setInput('body');
