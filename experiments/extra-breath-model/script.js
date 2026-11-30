// BREATH MODEL (extra demo, not numbered) (self-trained ml5 NeuralNetwork on bodyPose data)
// The camera can't see real breathing, but it can see a breathing *gesture*:
// arms rise and open as you breathe in, lower and close as you breathe out.
//
// 1. Record examples: hold 1 / 2 / 3 while doing the gesture,
//    or press G for guided recording (follow the circle, it labels for you).
// 2. Press T to train the NeuralNetwork in the browser.
// 3. The live prediction drives the breathing circle.
// 4. Press S to download the model, then put the 3 files in the model/ folder next to this file
//    so this page (and later the final site) loads it automatically.
//
// Inputs (12 numbers per frame), all relative to your shoulders so it works
// wherever you stand: elbow + wrist positions (8) and wrist movement (4).
// Movement matters: halfway up looks the same on the way in and on the way out.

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

// ---------- settings ----------

const LABELS = ['inhale', 'exhale', 'rest'];
const LABEL_COLORS = { inhale: '#6fa8ff', exhale: '#ffc94a', rest: '#8a8a85' };
const EPOCHS = 60;
const MIN_SAMPLES = 30; // per label, recommended minimum
const MIN_CONF = 0.3;
const MOTION_WINDOW_MS = 250;
const SAVED_MODEL_URL = './model/model.json'; // put the 3 saved files in ./model/
const GUIDE = [
  { label: 'inhale', ms: 4000 },
  { label: 'exhale', ms: 4000 },
  { label: 'rest', ms: 2500 },
];

// ---------- state ----------

const state = {
  input: 'body', // 'body' | 'mouse'
  status: 'starting…',
  camera: false,
  recording: null, // label being recorded
  guided: false,
  model: 'none', // 'none' | 'training' | 'trained' | 'loaded'
  epoch: 0,
  loss: null,
  trainMs: null,
  prediction: null,
  probs: { inhale: 0, exhale: 0, rest: 0 },
  classifyMs: null,
  breath: 0.3, // 0 = fully out, 1 = fully in
  shoulderConf: 0,
  featuresOk: false,
  modelSource: '',
};

let pose = null;
let loadTime = null;
const rate = new RateCounter();
const classifyRate = new RateCounter();
let nn = null;
let samples = []; // { inputs: number[], label }
const lossHistory = [];
let rawPoints = [];
let features = null;
let classifying = false;

// ---------- canvas ----------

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
const toScreen = makeMapper(video, () => ({ W, H }));

// ---------- features ----------

const history = []; // { t, lw: [x,y], rw: [x,y] } relative wrist positions
const lastGood = {}; // last good relative position per keypoint

function computeFeatures(k) {
  const ls = k[KP.leftShoulder];
  const rs = k[KP.rightShoulder];
  state.shoulderConf = (ls.confidence + rs.confidence) / 2;
  if (ls.confidence < MIN_CONF || rs.confidence < MIN_CONF) return null;

  const cx = (ls.x + rs.x) / 2;
  const cy = (ls.y + rs.y) / 2;
  const scale = Math.hypot(ls.x - rs.x, ls.y - rs.y);
  if (scale < 10) return null;

  const rel = (i) => {
    const p = k[i];
    if (p.confidence > 0.2) lastGood[i] = [(p.x - cx) / scale, (p.y - cy) / scale];
    return lastGood[i] ?? [0, 0];
  };
  const le = rel(KP.leftElbow);
  const re = rel(KP.rightElbow);
  const lw = rel(KP.leftWrist);
  const rw = rel(KP.rightWrist);

  // movement of the wrists over the last ~250 ms
  const now = performance.now();
  history.push({ t: now, lw, rw });
  while (history.length && now - history[0].t > MOTION_WINDOW_MS) history.shift();
  const past = history[0];
  const dt = Math.max(0.05, (now - past.t) / 1000);
  const motion = [
    (lw[0] - past.lw[0]) / dt, (lw[1] - past.lw[1]) / dt,
    (rw[0] - past.rw[0]) / dt, (rw[1] - past.rw[1]) / dt,
  ].map((v) => Math.max(-5, Math.min(5, v)));

  return [...le, ...re, ...lw, ...rw, ...motion];
}

// ---------- bodyPose ----------

function onPoses(poses) {
  rate.tick();
  const p = poses[0];
  if (!p) {
    rawPoints = [];
    features = null;
    state.featuresOk = false;
    state.shoulderConf = 0;
    return;
  }
  rawPoints = p.keypoints.map((kp) => {
    const [x, y] = toScreen(kp.x, kp.y);
    return { x, y, c: kp.confidence };
  });
  features = computeFeatures(p.keypoints);
  state.featuresOk = !!features;
  if (!features) return;

  // record
  const label = state.guided ? guideLabel() : state.recording;
  if (label) samples.push({ inputs: features, label });

  // predict
  if ((state.model === 'trained' || state.model === 'loaded') && !classifying) classify(features);
}

async function classify(inputs) {
  classifying = true;
  const start = performance.now();
  try {
    const results = await nn.classify(inputs);
    state.classifyMs = Math.round(performance.now() - start);
    classifyRate.tick();
    const list = Array.isArray(results?.[0]) ? results[0] : results;
    for (const r of list ?? []) {
      if (r.label in state.probs) state.probs[r.label] += (r.confidence - state.probs[r.label]) * 0.35;
    }
    state.prediction = LABELS.reduce((a, b) => (state.probs[a] > state.probs[b] ? a : b));
  } catch (err) {
    errors.report(err);
  }
  classifying = false;
}

// ---------- neural network ----------

// TensorFlow (inside ml5) picks a backend (WebGPU / WebGL / CPU) asynchronously.
// bodyPose usually starts it, but if you train or load before that, it isn't ready
// and training crashes. So always wait for it first.
async function newNetwork() {
  if (typeof window.ml5 === 'undefined') throw new Error('ml5 did not load (offline, or the CDN is blocked).');
  await ml5.tf?.ready?.();
  state.backend = ml5.tf?.getBackend?.() ?? '?';
  nn?.dispose?.();
  nn = ml5.neuralNetwork({ task: 'classification', debug: false });
}

function counts() {
  const c = { inhale: 0, exhale: 0, rest: 0 };
  for (const s of samples) c[s.label]++;
  return c;
}

async function train() {
  if (state.model === 'training') return;
  const c = counts();
  const used = LABELS.filter((l) => c[l] > 0);
  if (used.length < 2) {
    showNotice('Record at least two labels first (hold 1, 2 or 3, or press G for guided recording).');
    return;
  }
  const low = LABELS.filter((l) => c[l] > 0 && c[l] < MIN_SAMPLES);
  if (low.length) showNotice(`Few samples for: ${low.join(', ')} (under ${MIN_SAMPLES}). Training anyway, results may be poor.`);
  else hideNotice();

  stopGuide();
  state.recording = null;
  state.model = 'training';
  state.epoch = 0;
  lossHistory.length = 0;
  const started = performance.now();
  console.log(`[breath] training on ${samples.length} samples`, c);

  try {
    await newNetwork();
    for (const s of samples) nn.addData(s.inputs, [s.label]);
    nn.normalizeData();
    await new Promise((resolve, reject) => {
      const whileTraining = (epoch, logs) => {
        state.epoch = epoch + 1;
        state.loss = logs?.loss ?? null;
        state.acc = logs?.acc ?? null;
        state.valAcc = logs?.val_acc ?? null;
        if (state.loss !== null) lossHistory.push(state.loss);
      };
      const done = (_result, err) => (err ? reject(err) : resolve());
      const result = nn.train({ epochs: EPOCHS, batchSize: 32 }, whileTraining, done);
      result?.catch?.(reject);
    });
    state.trainMs = Math.round(performance.now() - started);
    state.model = 'trained';
    state.modelSource = 'trained now';
    console.log(`[breath] trained in ${state.trainMs} ms, final loss ${state.loss}`);
  } catch (err) {
    state.model = 'none';
    errors.report(err);
    showNotice(`Training failed: ${err.message ?? err}`);
  }
}

async function loadModel(source, label) {
  try {
    await newNetwork();
    state.status = 'loading saved model…';
    await nn.load(source);
    state.model = 'loaded';
    state.modelSource = label;
    state.status = 'ready';
    hideNotice();
    console.log(`[breath] model loaded from ${label}`);
  } catch (err) {
    state.model = 'none';
    state.status = 'ready';
    errors.report(err);
    showNotice(`Could not load the model: ${err.message ?? err}`);
  }
}

// Load ./model/model.json automatically if it exists
async function tryAutoLoad() {
  try {
    const res = await fetch(SAVED_MODEL_URL, { method: 'GET' });
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok || type.includes('html')) return; // some servers answer a missing file with an HTML page
    await loadModel(SAVED_MODEL_URL, 'model/ folder');
  } catch {
    // no saved model yet, that's fine
  }
}

function downloadJSON(obj, name) {
  const blob = new Blob([JSON.stringify(obj)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- guided recording ----------

const guide = { start: 0, phase: 0 };
function startGuide() {
  if (state.input !== 'body') {
    showNotice('Guided recording needs the camera (press B).');
    return;
  }
  state.guided = true;
  guide.start = performance.now();
}
function stopGuide() {
  state.guided = false;
}
function guidePhase(now = performance.now()) {
  const total = GUIDE.reduce((s, g) => s + g.ms, 0);
  let t = (now - guide.start) % total;
  for (let i = 0; i < GUIDE.length; i++) {
    if (t < GUIDE[i].ms) return { i, progress: t / GUIDE[i].ms, ...GUIDE[i] };
    t -= GUIDE[i].ms;
  }
  return { i: 0, progress: 0, ...GUIDE[0] };
}
// skip the first 15% of each phase: that's where you are still switching direction
function guideLabel() {
  const ph = guidePhase();
  return ph.progress > 0.15 ? ph.label : null;
}

// ---------- input ----------

async function setInput(kind) {
  pose?.detectStop?.();
  hideNotice();
  state.input = kind;
  stopGuide();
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
      loadTime = loaded.loadTime;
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
  showNotice(`${message} Switched to mouse: move up/down to simulate breathing.`, 'Try bodyPose again', () => setInput('body'));
}

let mouseY = 0.5;
window.addEventListener('pointermove', (e) => {
  mouseY = e.clientY / window.innerHeight;
});

const modelInput = document.getElementById('model-files');
const dataInput = document.getElementById('data-file');
modelInput.addEventListener('change', () => {
  if (modelInput.files.length) loadModel(modelInput.files, 'uploaded files');
  modelInput.value = '';
});
dataInput.addEventListener('change', async () => {
  const file = dataInput.files[0];
  dataInput.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const valid = data.filter((s) => Array.isArray(s.inputs) && s.inputs.length === 12 && LABELS.includes(s.label));
    samples.push(...valid);
    console.log(`[breath] loaded ${valid.length} samples`);
  } catch (err) {
    errors.report(err);
    showNotice('That file is not a valid breath-data JSON.');
  }
});

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const key = e.key.toLowerCase();
  const idx = ['1', '2', '3'].indexOf(key);
  if (idx >= 0) {
    if (state.input !== 'body') showNotice('Recording needs the camera (press B).');
    else {
      stopGuide();
      state.recording = LABELS[idx];
    }
  }
  if (key === 'g') (state.guided ? stopGuide : startGuide)();
  if (key === 't') train();
  if (key === 's') {
    if (state.model === 'trained' || state.model === 'loaded') nn.save('model');
    else showNotice('Train a model first (T).');
  }
  if (key === 'l') modelInput.click();
  if (key === 'd') downloadJSON(samples, 'breath-data.json');
  if (key === 'u') dataInput.click();
  if (key === 'c') {
    samples = [];
    history.length = 0;
  }
  if (key === 'b') setInput('body');
  if (key === 'm') setInput('mouse');
  if (key === 'v') video.classList.toggle('off');
});
window.addEventListener('keyup', (e) => {
  if (['1', '2', '3'].includes(e.key)) state.recording = null;
});

// ---------- breath value (the signal you'd map to animation) ----------

const breathCircle = { r: 0 };
const radiusTo = gsap.quickTo(breathCircle, 'r', { duration: 0.6, ease: 'sine.out' });

function updateBreath() {
  if (state.input === 'mouse') {
    state.breath = 1 - mouseY;
  } else if (state.model === 'trained' || state.model === 'loaded') {
    const { inhale, exhale } = state.probs;
    state.breath += (inhale - exhale) * 0.012;
    state.breath = Math.max(0, Math.min(1, state.breath));
  }
  if (state.guided) return; // in guided mode the circle follows the guide instead
  const base = Math.min(W, H);
  radiusTo(base * (0.08 + state.breath * 0.18));
}

// ---------- drawing ----------

const BONES = [[5, 7], [7, 9], [6, 8], [8, 10], [5, 6]];
function drawSkeleton() {
  if (!rawPoints.length || state.input !== 'body') return;
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  for (const [a, b] of BONES) {
    if (rawPoints[a].c < MIN_CONF || rawPoints[b].c < MIN_CONF) continue;
    ctx.beginPath();
    ctx.moveTo(rawPoints[a].x, rawPoints[a].y);
    ctx.lineTo(rawPoints[b].x, rawPoints[b].y);
    ctx.stroke();
  }
  [5, 6, 7, 8, 9, 10].forEach((i) => {
    const p = rawPoints[i];
    if (p.c < 0.2) return;
    ctx.fillStyle = i >= 9 ? '#ffc94a' : 'rgba(255,255,255,0.6)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, i >= 9 ? 6 : 4, 0, Math.PI * 2);
    ctx.fill();
  });
}

function drawBreathCircle(now) {
  const cx = W / 2;
  const cy = H / 2;
  let label = state.prediction;
  let color = label ? LABEL_COLORS[label] : 'rgba(255,255,255,0.3)';

  // guided mode: the circle shows what to do instead of the prediction
  if (state.guided) {
    const ph = guidePhase(now);
    const target = ph.label === 'inhale' ? ph.progress : ph.label === 'exhale' ? 1 - ph.progress : 0;
    const base = Math.min(W, H);
    breathCircle.r = base * (0.08 + target * 0.18);
    label = ph.label;
    color = LABEL_COLORS[label];
  }

  ctx.lineWidth = 2;
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(4, breathCircle.r), 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 0.08;
  ctx.fillStyle = color;
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.fillStyle = '#ecebe6';
  ctx.textAlign = 'center';
  ctx.font = '600 16px ui-monospace, Menlo, monospace';
  const text = state.guided
    ? { inhale: 'breathe in · arms up', exhale: 'breathe out · arms down', rest: 'rest' }[label]
    : state.input === 'mouse' ? 'mouse: up = in, down = out'
    : state.model === 'trained' || state.model === 'loaded' ? label ?? ''
    : 'record examples, then train (T)';
  ctx.fillText(text, cx, cy + breathCircle.r + 32);

  const rec = state.guided ? guideLabel() : state.recording;
  if (rec) {
    ctx.fillStyle = '#ff2a1f';
    ctx.beginPath();
    ctx.arc(cx - 70, 40, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ecebe6';
    ctx.font = '13px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`recording ${rec} (${counts()[rec]})`, cx - 56, 44);
  }
}

// Loss chart (training progress) and prediction bars, bottom left
function drawCharts() {
  const x = 16;
  const w = 240;
  let y = H - 16;

  // prediction bars
  if (state.model === 'trained' || state.model === 'loaded') {
    ctx.font = '11px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'left';
    for (const l of [...LABELS].reverse()) {
      y -= 18;
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(x + 56, y, w - 56, 8);
      ctx.fillStyle = LABEL_COLORS[l];
      ctx.fillRect(x + 56, y, (w - 56) * state.probs[l], 8);
      ctx.fillStyle = '#8a8a85';
      ctx.fillText(l, x, y + 8);
    }
    y -= 14;
  }

  // loss chart
  if (lossHistory.length > 1) {
    const h = 70;
    y -= h;
    ctx.fillStyle = 'rgba(11,11,13,0.8)';
    ctx.fillRect(x, y, w, h);
    const max = Math.max(...lossHistory);
    ctx.strokeStyle = '#ffc94a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    lossHistory.forEach((v, i) => {
      const px = x + (i / (EPOCHS - 1)) * w;
      const py = y + h - (v / max) * (h - 8) - 4;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.fillStyle = '#8a8a85';
    ctx.fillText('loss', x + 4, y + 12);
  }
}

// ---------- panel + loop ----------

const hud = createHud(
  document.getElementById('hud'),
  'Breath model (extra)',
  `hold <kbd>1</kbd> inhale <kbd>2</kbd> exhale <kbd>3</kbd> rest<br>
   <kbd>G</kbd> guided recording <kbd>T</kbd> train<br>
   <kbd>S</kbd> save model <kbd>L</kbd> load model files<br>
   <kbd>D</kbd> download data <kbd>U</kbd> upload data <kbd>C</kbd> clear<br>
   <kbd>B</kbd> bodyPose <kbd>M</kbd> mouse <kbd>V</kbd> preview <kbd>Tab</kbd> hide`
);
const fps = new Fps();

function render() {
  const now = performance.now();
  updateBreath();

  ctx.fillStyle = '#0c0c10';
  ctx.fillRect(0, 0, W, H);
  drawSkeleton();
  drawBreathCircle(now);
  drawCharts();

  const isBody = state.input === 'body';
  const c = counts();
  const trainedish = state.model === 'trained' || state.model === 'loaded';
  let status = state.status;
  if (isBody && status === 'ready') {
    if (rate.value === 0) status = 'running, no results yet';
    else if (!state.featuresOk) status = 'shoulders not visible, step back';
    else status = 'tracking';
  }
  const modelText = {
    none: 'not trained',
    training: `training ${state.epoch}/${EPOCHS}`,
    trained: `trained (${state.trainMs} ms)`,
    loaded: `loaded (${state.modelSource})`,
  }[state.model];

  hud.set('input', isBody ? 'bodyPose (MoveNet)' : 'mouse (simulated breath)');
  hud.set('status', status);
  hud.set('pose load time', isBody ? (loadTime ? `${loadTime} ms` : '…') : '–');
  hud.set('detections/s', isBody ? rate.value : '–');
  hud.set('camera', video.videoWidth ? `${video.videoWidth}×${video.videoHeight}` : 'off');
  hud.set('shoulders', isBody ? `${state.featuresOk ? 'visible' : 'not visible'} · ${state.shoulderConf.toFixed(2)}` : '–');
  hud.set('features', features ? `12 · motion ${features.slice(8).map((v) => v.toFixed(1)).join(' ')}` : '–');
  hud.set('recording', state.guided ? `guided (${guidePhase(now).label})` : state.recording ?? 'off');
  hud.set('samples', `in ${c.inhale} · out ${c.exhale} · rest ${c.rest}`);
  hud.set('model', modelText);
  hud.set('loss', state.loss !== null ? state.loss.toFixed(4) : '–');
  // accuracy on the training data / on the 10% ml5 keeps apart for validation
  hud.set('accuracy', state.acc != null ? `train ${Math.round(state.acc * 100)}% · val ${state.valAcc != null ? Math.round(state.valAcc * 100) + '%' : '–'}` : '–');
  hud.set('tf backend', state.backend ?? (window.ml5?.tf?.getBackend?.() || '…'));
  hud.set('prediction', trainedish && isBody ? `${state.prediction ?? '…'} (${(state.probs[state.prediction] ?? 0).toFixed(2)})` : '–');
  hud.set('classify', trainedish && isBody ? `${state.classifyMs ?? '…'} ms · ${classifyRate.value}/s` : '–');
  hud.set('breath value', state.breath.toFixed(2));
  hud.set('error', errors.last || 'none');
  hud.set('render fps', fps.tick());
}

gsap.ticker.add(render);
setInput('body');
tryAutoLoad();
