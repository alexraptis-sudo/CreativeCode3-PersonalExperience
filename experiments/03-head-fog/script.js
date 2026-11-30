// 03 · HEAD FOG
// A cloud of fog sits around your head (tracked with bodyPose: nose, eyes, ears).
// Brush it away with your hands (wrists). It slowly creeps back, like thoughts do.
//
//   B = bodyPose   M = mouse fallback (fog around a placeholder head)
//
// What to test: does brushing feel natural? How fast should fog return?
// What happens when your hands cover your face? (head confidence drops: see "head" row)
// The "clarity" value is the ML signal you would map to animation later.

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

const FOG_COUNT = 650;
const HOLD_MS = 1000; // keep the last head position this long when tracking drops
const MIN_CONF = 0.3;
const VIEWS = ['dim', 'dither', 'off'];

// ---------- state ----------

const state = {
  input: 'body', // 'body' | 'mouse'
  status: 'starting…',
  camera: false,
  view: 'dim',
  skeleton: true,
  regrow: 0.006, // how fast fog returns (per frame)
  fogOpacity: 0, // faded in with GSAP
  clarity: 0,
  clearedAt: 0,
};

let model = null;
let loadTime = null;
const rate = new RateCounter();

// Head, smoothed. unit = roughly the head radius in screen pixels
const head = { x: 0, y: 0, unit: 80, conf: 0, seen: false, lastSeen: 0, tracking: 'lost' };
// Raw keypoints for the skeleton overlay
let rawPoints = [];

// Hands: smoothed position + speed in px/s
const hands = {
  left: { x: 0, y: 0, vx: 0, vy: 0, speed: 0, conf: 0, active: 0, t: 0, px: null, py: null },
  right: { x: 0, y: 0, vx: 0, vy: 0, speed: 0, conf: 0, active: 0, t: 0, px: null, py: null },
};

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

// ---------- fog particles ----------
// Each particle has a home position relative to the head (in "head units"),
// plus a displacement that hands create and that slowly springs back.

const fog = Array.from({ length: FOG_COUNT }, () => {
  const a = Math.random() * Math.PI * 2;
  // denser near the head, thinner further out
  const r = 0.2 + Math.pow(Math.random(), 0.7) * 1.9;
  return {
    a, r,
    size: 0.45 + Math.random() * 0.75,
    phase: Math.random() * 1000,
    speed: 0.15 + Math.random() * 0.35,
    dx: 0, dy: 0, vx: 0, vy: 0,
    x: 0, y: 0,
  };
});

// Soft blob sprite, drawn once and reused for every particle
const sprite = document.createElement('canvas');
sprite.width = sprite.height = 128;
{
  const s = sprite.getContext('2d');
  const g = s.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(225,225,232,0.55)');
  g.addColorStop(0.5, 'rgba(210,210,220,0.22)');
  g.addColorStop(1, 'rgba(200,200,210,0)');
  s.fillStyle = g;
  s.fillRect(0, 0, 128, 128);
}

function resetFog() {
  for (const p of fog) {
    gsap.to(p, { dx: 0, dy: 0, vx: 0, vy: 0, duration: 1.4, ease: 'power2.inOut', delay: Math.random() * 0.4 });
  }
}

// ---------- bodyPose ----------

function onPoses(poses) {
  rate.tick();
  const pose = poses[0];
  rawPoints = [];
  if (!pose) {
    hands.left.conf = hands.right.conf = 0;
    head.conf = 0;
    return;
  }
  const k = pose.keypoints;
  rawPoints = k.map((p) => {
    const [x, y] = toScreen(p.x, p.y);
    return { x, y, c: p.confidence };
  });

  // Head: average of confident nose/eye/ear points
  const headIds = [KP.nose, KP.leftEye, KP.rightEye, KP.leftEar, KP.rightEar];
  const good = headIds.filter((i) => k[i].confidence > MIN_CONF);
  head.conf = headIds.reduce((s, i) => s + k[i].confidence, 0) / headIds.length;

  if (good.length >= 2) {
    let x = 0;
    let y = 0;
    for (const i of good) {
      const [sx, sy] = toScreen(k[i].x, k[i].y);
      x += sx / good.length;
      y += sy / good.length;
    }
    // Head size: ear distance is best, eye distance or shoulders as backup
    const dist = (a, b) => {
      const [ax, ay] = toScreen(k[a].x, k[a].y);
      const [bx, by] = toScreen(k[b].x, k[b].y);
      return Math.hypot(ax - bx, ay - by);
    };
    let unit = null;
    if (k[KP.leftEar].confidence > MIN_CONF && k[KP.rightEar].confidence > MIN_CONF) unit = dist(KP.leftEar, KP.rightEar) * 0.75;
    else if (k[KP.leftEye].confidence > MIN_CONF && k[KP.rightEye].confidence > MIN_CONF) unit = dist(KP.leftEye, KP.rightEye) * 1.6;
    else if (k[KP.leftShoulder].confidence > MIN_CONF && k[KP.rightShoulder].confidence > MIN_CONF) unit = dist(KP.leftShoulder, KP.rightShoulder) * 0.33;

    if (!head.seen) {
      head.x = x;
      head.y = y;
      if (unit) head.unit = unit;
      head.seen = true;
    }
    head.tx = x;
    head.ty = y;
    if (unit) head.tunit = Math.max(30, unit);
    head.lastSeen = performance.now();
  }

  // Wrists (MoveNet's "left" is the person's left)
  updateHand(hands.left, k[KP.leftWrist], k[KP.leftElbow]);
  updateHand(hands.right, k[KP.rightWrist], k[KP.rightElbow]);
}

// Hands in front of the face are the hardest case for MoveNet: wrist confidence drops
// exactly when you brush the fog. So instead of dropping the wrist we:
//  1. accept low-confidence wrists (but ignore ones that jump unrealistically far)
//  2. estimate the wrist from the elbow + last known forearm direction
//  3. let the whole forearm push (see updateFog), elbows stay visible near the face
const WRIST_GOOD = 0.3;
const WRIST_MIN = 0.08;
const ELBOW_MIN = 0.2;

function updateHand(hand, wrist, elbow) {
  const now = performance.now();
  hand.conf = wrist.confidence;
  hand.elbowConf = elbow.confidence;

  if (elbow.confidence > ELBOW_MIN) {
    const [ex, ey] = toScreen(elbow.x, elbow.y);
    hand.etx = ex;
    hand.ety = ey;
    if (hand.ex === undefined) {
      hand.ex = ex;
      hand.ey = ey;
    }
    hand.elbowT = now;
  }
  const hasElbow = now - (hand.elbowT ?? 0) < 400;

  if (wrist.confidence >= WRIST_MIN) {
    const [x, y] = toScreen(wrist.x, wrist.y);
    const low = wrist.confidence < WRIST_GOOD;
    // low-confidence points sometimes snap to random places: ignore big jumps
    const jump = hand.px !== null && now - hand.t < 200 ? Math.hypot(x - hand.px, y - hand.py) : 0;
    if (!low || jump < head.unit * 2.5) {
      if (!low && hasElbow) {
        hand.fx = x - hand.etx; // remember the forearm direction
        hand.fy = y - hand.ety;
      }
      hand.source = low ? 'low confidence' : 'tracked';
      setHandTarget(hand, x, y);
      return;
    }
  }

  if (hasElbow && hand.fx !== undefined) {
    hand.source = 'estimated from elbow';
    setHandTarget(hand, hand.etx + hand.fx, hand.ety + hand.fy);
    return;
  }
  hand.source = now - hand.t < HAND_HOLD_MS ? 'held' : 'lost';
}

function setHandTarget(hand, x, y) {
  const now = performance.now();
  if (hand.px !== null && now - hand.t < 300) {
    const dt = Math.max(0.016, (now - hand.t) / 1000);
    const vx = (x - hand.px) / dt;
    const vy = (y - hand.py) / dt;
    hand.vx += (vx - hand.vx) * 0.5;
    hand.vy += (vy - hand.vy) * 0.5;
  } else {
    hand.vx = hand.vy = 0;
    hand.x = x;
    hand.y = y;
  }
  hand.px = x;
  hand.py = y;
  hand.tx = x;
  hand.ty = y;
  hand.t = now;
  hand.speed = Math.hypot(hand.vx, hand.vy);
}

// ---------- switching input ----------

async function setInput(kind) {
  model?.detectStop?.();
  hideNotice();
  state.input = kind;
  head.seen = false;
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
    if (!model) {
      state.status = 'loading bodyPose…';
      const loaded = await loadBodyPose();
      model = loaded.model;
      loadTime = loaded.loadTime;
    }
    if (state.input !== kind) return;
    model.detectStart(video, safeCallback(onPoses, errors));
    state.status = 'ready';
  } catch (err) {
    fallbackToMouse(err.code ? cameraMessage(err) : err.message);
  }
}

function fallbackToMouse(message) {
  state.input = 'mouse';
  state.status = 'fallback';
  showNotice(`${message} Switched to mouse.`, 'Try bodyPose again', () => setInput('body'));
}

// ---------- mouse ----------

let mouseInside = false;
window.addEventListener('pointermove', (e) => {
  mouseInside = true;
  if (state.input === 'mouse') setHandTarget(hands.right, e.clientX, e.clientY);
});
window.addEventListener('pointerleave', () => {
  mouseInside = false;
});

window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if (key === 'b') setInput('body');
  if (key === 'm') setInput('mouse');
  if (key === 'v') state.view = VIEWS[(VIEWS.indexOf(state.view) + 1) % VIEWS.length];
  if (key === 'k') state.skeleton = !state.skeleton;
  if (key === 'r') resetFog();
  if (key === '[') state.regrow = Math.max(0, +(state.regrow - 0.002).toFixed(3));
  if (key === ']') state.regrow = Math.min(0.05, +(state.regrow + 0.002).toFixed(3));
});

// ---------- per-frame updates ----------

function updateHead(now) {
  if (state.input === 'mouse') {
    head.tx = W / 2;
    head.ty = H * 0.45;
    head.tunit = Math.min(W, H) * 0.11;
    head.tracking = 'placeholder';
    if (!head.seen) {
      head.x = head.tx;
      head.y = head.ty;
      head.unit = head.tunit;
      head.seen = true;
    }
  } else {
    const since = now - head.lastSeen;
    head.tracking = !head.seen ? 'lost' : since < 150 ? 'live' : since < HOLD_MS ? 'held' : 'lost';
  }
  if (head.seen && head.tx !== undefined) {
    // Fog follows the head with a little lag, so it feels heavy
    head.x += (head.tx - head.x) * 0.2;
    head.y += (head.ty - head.y) * 0.2;
    if (head.tunit) head.unit += (head.tunit - head.unit) * 0.1;
  }
}

const HAND_HOLD_MS = 400;

function updateHands(now) {
  for (const hand of Object.values(hands)) {
    let visible;
    if (state.input === 'mouse') visible = hand === hands.right && mouseInside && now - hand.t < 2000;
    else visible = now - hand.t < HAND_HOLD_MS;
    hand.active += ((visible ? 1 : 0) - hand.active) * 0.25;

    // briefly lost: keep moving along the last direction (like a hand mid-swipe)
    const lostFor = now - hand.t;
    if (state.input === 'body' && lostFor > 120 && lostFor < HAND_HOLD_MS && hand.tx !== undefined) {
      hand.tx += hand.vx / 60;
      hand.ty += hand.vy / 60;
    }
    if (hand.tx !== undefined) {
      hand.x += (hand.tx - hand.x) * 0.5;
      hand.y += (hand.ty - hand.y) * 0.5;
    }
    hand.hasElbow = state.input === 'body' && now - (hand.elbowT ?? 0) < 400 && hand.etx !== undefined;
    if (hand.hasElbow) {
      hand.ex += (hand.etx - hand.ex) * 0.5;
      hand.ey += (hand.ety - hand.ey) * 0.5;
    }
    // speed decays when no new data arrives (hand stopped or lost)
    if (now - hand.t > 120) {
      hand.vx *= 0.85;
      hand.vy *= 0.85;
      hand.speed = Math.hypot(hand.vx, hand.vy);
    }
  }
}

let brushing = false;
function updateFog(t) {
  const u = head.unit;
  const pushR = Math.max(70, u * 1.15);
  const activeHands = Object.values(hands).filter((h) => h.active > 0.05);
  brushing = false;
  let cleared = 0;

  for (const p of fog) {
    // gentle drifting: each particle wobbles around its home position
    const wob = Math.sin(t * p.speed + p.phase) * 0.18;
    const homeX = head.x + Math.cos(p.a + wob * 0.5) * (p.r + wob) * u;
    const homeY = head.y + Math.sin(p.a + wob * 0.5) * (p.r + wob) * u * 0.9;
    const x = homeX + p.dx;
    const y = homeY + p.dy;

    for (const h of activeHands) {
      // closest point on the forearm (elbow → wrist); without an elbow it's just the wrist
      let cx = h.x;
      let cy = h.y;
      let r = pushR;
      if (h.hasElbow) {
        const sx = h.x - h.ex;
        const sy = h.y - h.ey;
        const len2 = sx * sx + sy * sy;
        const tt = len2 > 1 ? Math.max(0, Math.min(1, ((x - h.ex) * sx + (y - h.ey) * sy) / len2)) : 1;
        cx = h.ex + sx * tt;
        cy = h.ey + sy * tt;
        r = pushR * (0.55 + 0.45 * tt); // strongest at the hand, softer near the elbow
      }
      const ddx = x - cx;
      const ddy = y - cy;
      const d = Math.hypot(ddx, ddy);
      if (d < r && d > 0.01) {
        const falloff = 1 - d / r;
        // pushed away from the hand, extra push in the direction the hand moves
        const sp = Math.min(h.speed / 500, 3);
        const f = falloff * (0.5 + sp) * 2.2 * h.active;
        p.vx += (ddx / d) * f;
        p.vy += (ddy / d) * f;
        if (h.speed > 1) {
          p.vx += (h.vx / h.speed) * f * 0.8;
          p.vy += (h.vy / h.speed) * f * 0.8;
        }
        if (sp > 0.2) brushing = true;
      }
    }

    p.vx *= 0.88;
    p.vy *= 0.88;
    p.dx += p.vx;
    p.dy += p.vy;
    // fog creeps back home
    p.dx *= 1 - state.regrow;
    p.dy *= 1 - state.regrow;

    p.x = homeX + p.dx;
    p.y = homeY + p.dy;
    const disp = Math.hypot(p.dx, p.dy);
    p.alpha = Math.max(0, 1 - disp / (u * 2.6));
    if (disp > u * 1.2) cleared++;
  }

  // clarity = share of fog pushed away, smoothed
  const raw = cleared / fog.length;
  state.clarity += (raw - state.clarity) * 0.1;

  // A small "event": head cleared for one second
  if (state.clarity > 0.8) {
    if (!state.clearedAt) state.clearedAt = performance.now();
    else if (performance.now() - state.clearedAt > 1000 && !clearMessage.shown) showClearMessage();
  } else {
    state.clearedAt = 0;
    if (state.clarity < 0.5) clearMessage.shown = false;
  }
}

const clearMessage = { alpha: 0, y: 0, shown: false };
function showClearMessage() {
  clearMessage.shown = true;
  console.log('[03] head cleared');
  gsap.fromTo(clearMessage, { alpha: 0, y: 12 }, { alpha: 1, y: 0, duration: 0.8, ease: 'power2.out' });
  gsap.to(clearMessage, { alpha: 0, duration: 1.2, delay: 2 });
}

// ---------- drawing ----------

const sample = document.createElement('canvas');
const sctx = sample.getContext('2d', { willReadFrequently: true });

function drawBackground() {
  ctx.fillStyle = '#0c0c10';
  ctx.fillRect(0, 0, W, H);
  if (state.view === 'off' || state.input === 'mouse' || !video.videoWidth) {
    if (state.input === 'mouse') drawPlaceholderHead();
    return;
  }
  const fit = coverFit(video.videoWidth, video.videoHeight, W, H);
  if (state.view === 'dim') {
    ctx.save();
    ctx.filter = 'grayscale(1) brightness(0.55) contrast(1.15)';
    ctx.translate(W, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, fit.x, fit.y, fit.w, fit.h);
    ctx.restore();
    return;
  }
  // 'dither': simple square dither, like demo 01
  const cell = 9;
  const cols = Math.ceil(W / cell);
  const rows = Math.ceil(H / cell);
  sample.width = cols;
  sample.height = rows;
  const f = coverFit(video.videoWidth, video.videoHeight, cols, rows);
  sctx.save();
  sctx.translate(cols, 0);
  sctx.scale(-1, 1);
  sctx.drawImage(video, f.x, f.y, f.w, f.h);
  sctx.restore();
  const data = sctx.getImageData(0, 0, cols, rows).data;
  const path = new Path2D();
  for (let i = 0, p = 0; i < cols * rows; i++, p += 4) {
    const l = (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) / 255;
    if (l < 0.18) continue;
    const s = cell * Math.min(0.9, l);
    const x = (i % cols) * cell + (cell - s) / 2;
    const y = Math.floor(i / cols) * cell + (cell - s) / 2;
    path.rect(x, y, s, s);
  }
  ctx.fillStyle = '#5b5b66';
  ctx.fill(path);
}

function drawPlaceholderHead() {
  ctx.fillStyle = '#26262e';
  ctx.beginPath();
  ctx.ellipse(head.x, head.y, head.unit * 0.75, head.unit * 0.95, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(head.x, head.y + head.unit * 2.6, head.unit * 2.2, head.unit * 1.4, 0, Math.PI, 0);
  ctx.fill();
}

function drawFog() {
  const u = head.unit;
  ctx.save();
  for (const p of fog) {
    const a = p.alpha * state.fogOpacity;
    if (a < 0.02) continue;
    const s = p.size * u * 1.5;
    ctx.globalAlpha = a;
    ctx.drawImage(sprite, p.x - s / 2, p.y - s / 2, s, s);
  }
  ctx.restore();
}

const BONES = [[5, 7], [7, 9], [6, 8], [8, 10], [5, 6], [5, 11], [6, 12], [11, 12]];
function drawSkeleton() {
  if (!state.skeleton) return;
  if (state.input === 'body' && rawPoints.length) {
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1.5;
    for (const [a, b] of BONES) {
      if (rawPoints[a].c < MIN_CONF || rawPoints[b].c < MIN_CONF) continue;
      ctx.beginPath();
      ctx.moveTo(rawPoints[a].x, rawPoints[a].y);
      ctx.lineTo(rawPoints[b].x, rawPoints[b].y);
      ctx.stroke();
    }
    rawPoints.forEach((p, i) => {
      if (p.c < MIN_CONF || i > 12) return;
      ctx.fillStyle = i <= 4 ? 'rgba(80,140,255,0.9)' : 'rgba(255,255,255,0.4)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  // head circle: blue when live, dashed when held, red when lost
  if (head.seen) {
    ctx.lineWidth = 1;
    ctx.setLineDash(head.tracking === 'held' ? [4, 4] : []);
    ctx.strokeStyle = head.tracking === 'lost' ? 'rgba(255,60,60,0.6)' : 'rgba(80,140,255,0.6)';
    ctx.beginPath();
    ctx.arc(head.x, head.y, head.unit, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // hands with push radius
  const pushR = Math.max(70, head.unit * 1.15);
  for (const h of Object.values(hands)) {
    if (h.active < 0.05) continue;
    // colour shows where the position comes from
    const rgb = { tracked: '255,201,74', 'low confidence': '255,140,60', 'estimated from elbow': '255,60,200', held: '160,160,160' }[h.source] ?? '255,201,74';
    ctx.strokeStyle = `rgba(${rgb},${0.35 * h.active})`;
    ctx.beginPath();
    ctx.arc(h.x, h.y, pushR, 0, Math.PI * 2);
    ctx.stroke();
    if (h.hasElbow) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = `rgba(${rgb},${0.6 * h.active})`;
      ctx.beginPath();
      ctx.moveTo(h.ex, h.ey);
      ctx.lineTo(h.x, h.y);
      ctx.stroke();
      ctx.lineWidth = 1;
    }
    ctx.fillStyle = `rgba(${rgb},${h.active})`;
    ctx.beginPath();
    ctx.arc(h.x, h.y, 6, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawClarityBar() {
  const w = 220;
  const x = (W - w) / 2;
  const y = H - 40;
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.fillRect(x, y, w, 4);
  ctx.fillStyle = '#ffc94a';
  ctx.fillRect(x, y, w * state.clarity, 4);
  ctx.fillStyle = 'rgba(236,235,230,0.7)';
  ctx.font = '11px ui-monospace, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`clarity ${Math.round(state.clarity * 100)}%`, W / 2, y - 8);

  if (clearMessage.alpha > 0.01) {
    ctx.globalAlpha = clearMessage.alpha;
    ctx.fillStyle = '#ecebe6';
    ctx.font = '600 22px ui-monospace, Menlo, monospace';
    ctx.fillText('your head is clear', W / 2, H * 0.15 + clearMessage.y);
    ctx.globalAlpha = 1;
  }
}

// ---------- panel + loop ----------

const hud = createHud(
  document.getElementById('hud'),
  '03 · Head fog',
  `<kbd>B</kbd> bodyPose <kbd>M</kbd> mouse<br>
   <kbd>V</kbd> view (dim / dither / off) <kbd>K</kbd> skeleton<br>
   <kbd>[</kbd> <kbd>]</kbd> fog return speed <kbd>R</kbd> reset fog<br>
   hand colour: <span style="color:#ffc94a">tracked</span> · <span style="color:#ff8c3c">low conf</span> · <span style="color:#ff3cc8">from elbow</span> · <span style="color:#a0a0a0">held</span><br>
   <kbd>Tab</kbd> hide`
);
const fps = new Fps();

function render() {
  const now = performance.now();
  const t = now / 1000;
  updateHead(now);
  updateHands(now);
  if (head.seen) updateFog(t);

  drawBackground();
  if (head.seen) drawFog();
  drawSkeleton();
  drawClarityBar();

  const isBody = state.input === 'body';
  let status = state.status;
  if (isBody && status === 'ready') {
    if (rate.value === 0) status = 'running, no results yet';
    else if (head.tracking === 'lost') status = 'no head in view';
    else if (head.tracking === 'held') status = 'head hidden, holding position';
    else status = brushing ? 'tracking · brushing' : 'tracking';
  }
  const handRow = (h) =>
    isBody
      ? `${h.source ?? 'lost'} · ${h.conf.toFixed(2)} · ${Math.round(h.speed)} px/s`
      : h === hands.right ? `${Math.round(h.speed)} px/s` : '–';

  hud.set('input', isBody ? 'bodyPose (MoveNet)' : 'mouse');
  hud.set('status', status);
  hud.set('load time', isBody ? (loadTime ? `${loadTime} ms` : '…') : '–');
  hud.set('detections/s', isBody ? rate.value : '–');
  hud.set('camera', video.videoWidth ? `${video.videoWidth}×${video.videoHeight}` : 'off');
  hud.set('head', isBody ? `${head.tracking} · conf ${head.conf.toFixed(2)}` : head.tracking);
  hud.set('head size', `${Math.round(head.unit * 2)} px`);
  hud.set('left wrist', handRow(hands.left));
  hud.set('right wrist', handRow(hands.right));
  hud.set('brushing', brushing ? 'yes' : 'no');
  hud.set('clarity', `${Math.round(state.clarity * 100)}%`);
  hud.set('fog return', `${(state.regrow * 1000).toFixed(0)} / 1000 per frame`);
  hud.set('fog particles', FOG_COUNT);
  hud.set('view', state.view);
  hud.set('error', errors.last || 'none');
  hud.set('render fps', fps.tick());
}

gsap.ticker.add(render);
gsap.to(state, { fogOpacity: 1, duration: 2.5, ease: 'power2.inOut', delay: 0.3 });
setInput('body');
