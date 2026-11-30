// 08 · TECHNICAL LIMITATIONS
// Live checks on this device + an overview of every limitation found in 01–07.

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


// ---------- overview table ----------

const LIMITS = [
  ['No camera, camera blocked, in use or unplugged', 'getUserMedia error name (NotAllowed, NotFound, NotReadable); track "ended" event', 'Clear message per case, retry button, the whole experience also works with mouse/keyboard', '01–03, 07, breath, app'],
  ['Page not on https', 'window.isSecureContext', 'Host on https (personal hosting); message explains why the camera is off', 'every camera demo'],
  ['ml5 / CDN does not load, or the model loads very slowly', '`ml5` missing on window; 30 s timeout', 'Message + mouse fallback; loading screen with steps. Option: self-host ml5 so the CDN is not needed', '02, 03, 07, breath, app'],
  ['ml5 returns a Promise when used without p5.js', '`detectStart` is not a function', 'Use the model from the ready callback, verify it has detectStart', '02, 03, 07, 08'],
  ['TensorFlow backend (WebGPU/WebGL) not ready yet', '"backend has not yet been initialized" error', 'await ml5.tf.ready() before creating or training a NeuralNetwork', 'breath'],
  ['Low light, low contrast', 'Low keypoint confidence; low image brightness', 'Auto-levels on the image, confidence thresholds, status asks to improve lighting', '01, 03'],
  ['Body not (fully) in frame / too close', 'Shoulder confidence below 0.3', 'Status "step back", keep the last good value instead of jumping', '07, breath, app'],
  ['Hands in front of the face (occlusion)', 'Wrist confidence drops when hands overlap the face', 'Lower threshold, ignore jumps, estimate wrist from elbow, whole forearm pushes, hold 0.4 s', '03'],
  ['Jittery detections', 'Frame-to-frame noise in keypoints', 'Smoothing (moving average) + GSAP quickTo; adjustable with [ ]', '02, 03, 07'],
  ['Different body sizes and distances', 'Raw pixel values differ per person', 'All values relative to shoulder width; calibration keys (C / N)', '07, breath'],
  ['Real breathing is not visible on a webcam', 'Tested + teacher feedback', 'Breathing gesture classified by a self-trained NeuralNetwork; DrawSVG guide shows the rhythm', '06, breath'],
  ['Hidden tab pauses the page', 'visibilitychange / document.hidden', 'Pause detection while hidden; keep the tab visible while training', 'breath, app'],
  ['Slow device / low frame rate', 'FPS meter, CPU cores, backend', 'Camera at 640×480, fewer particles, bigger cells; values shown in every panel', 'all'],
  ['Too little or unbalanced training data', 'Sample count per label, validation accuracy', 'Warning under 30 samples per label; guided recording; save/load data to add more', 'breath'],
  ['SplitText before fonts load', 'document.fonts.ready', 'Wait for fonts before splitting', '05'],
  ['ScrollTrigger positions off around pinned sections', 'Wrong section reported while scrolling', 'Create triggers in page order (after pins), ScrollTrigger.refresh()', '04'],
  ['Phone / tablet (brief: desktop only)', 'pointer: coarse, small viewport', 'Show a "best on desktop" note; mouse fallback still works', 'to do'],
];

const limitsBody = document.getElementById('limits');
for (const row of LIMITS) {
  const tr = document.createElement('tr');
  row.forEach((cell) => {
    const td = document.createElement('td');
    td.textContent = cell.replaceAll('`', '');
    tr.append(td);
  });
  limitsBody.append(tr);
}

// ---------- live checks ----------

const checksBody = document.getElementById('checks');
const rows = {};
function check(id, label, ifFail) {
  const tr = document.createElement('tr');
  tr.innerHTML = '<td></td><td><span class="status idle">…</span></td><td></td>';
  tr.children[0].textContent = label;
  tr.children[2].textContent = ifFail;
  checksBody.append(tr);
  rows[id] = tr.querySelector('.status');
}
function set(id, status, text) {
  rows[id].className = `status ${status}`;
  rows[id].textContent = text;
}

check('secure', 'Secure context (https / localhost)', 'Camera cannot start: host on https');
check('media', 'Camera API available', 'Mouse/keyboard fallback only');
check('devices', 'Camera found', 'Mouse/keyboard fallback only');
check('permission', 'Camera permission', 'Explain how to allow it; fallback');
check('ml5', 'ml5 loaded from CDN', 'No ML: fallback; consider self-hosting ml5');
check('gpu', 'WebGPU / WebGL2', 'TensorFlow falls back to slower backends');
check('cores', 'CPU cores', 'Lower detection rate, fewer particles');
check('memory', 'Device memory', 'Smaller models / less effects');
check('screen', 'Screen size (desktop)', 'Brief targets desktop: show a note');
check('pointer', 'Pointer type', 'Touch: no hover, show a desktop note');
check('motion', 'Reduced motion preference', 'Tone down large animations');
check('fps', 'Render frame rate', 'Reduce effects');
check('camera', 'Camera test (button)', 'See the message');
check('model', 'bodyPose test (button)', 'See the message');

async function runChecks() {
  set('secure', isSecureContext ? 'ok' : 'fail', isSecureContext ? 'yes' : 'no');
  const hasMedia = !!navigator.mediaDevices?.getUserMedia;
  set('media', hasMedia ? 'ok' : 'fail', hasMedia ? 'yes' : 'no');

  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const cams = devices.filter((d) => d.kind === 'videoinput').length;
    set('devices', cams ? 'ok' : 'fail', cams ? `${cams} found` : 'none');
  } catch {
    set('devices', 'warn', 'unknown');
  }

  try {
    const p = await navigator.permissions.query({ name: 'camera' });
    const show = () => set('permission', p.state === 'granted' ? 'ok' : p.state === 'denied' ? 'fail' : 'warn', p.state);
    show();
    p.onchange = show;
  } catch {
    set('permission', 'warn', 'not reported by this browser');
  }

  set('ml5', typeof window.ml5 !== 'undefined' ? 'ok' : 'fail', typeof window.ml5 !== 'undefined' ? `yes${window.ml5.version ? ' · v' + window.ml5.version : ''}` : 'no');

  const webgpu = 'gpu' in navigator;
  const webgl2 = !!document.createElement('canvas').getContext('webgl2');
  set('gpu', webgpu || webgl2 ? 'ok' : 'warn', `WebGPU ${webgpu ? 'yes' : 'no'} · WebGL2 ${webgl2 ? 'yes' : 'no'}`);

  const cores = navigator.hardwareConcurrency;
  set('cores', !cores ? 'warn' : cores >= 4 ? 'ok' : 'warn', cores ? `${cores}` : 'unknown');
  const mem = navigator.deviceMemory;
  set('memory', mem === undefined ? 'idle' : mem >= 4 ? 'ok' : 'warn', mem === undefined ? 'not reported by this browser' : `≥ ${mem} GB`);

  const wide = innerWidth >= 1024;
  set('screen', wide ? 'ok' : 'warn', `${innerWidth}×${innerHeight}`);
  const coarse = matchMedia('(pointer: coarse)').matches;
  set('pointer', coarse ? 'warn' : 'ok', coarse ? 'touch' : 'mouse / trackpad');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  set('motion', reduced ? 'warn' : 'ok', reduced ? 'reduce' : 'no preference');

  // frame rate over one second
  let frames = 0;
  const t0 = performance.now();
  await new Promise((resolve) => {
    const tick = () => {
      frames++;
      if (performance.now() - t0 < 1000) requestAnimationFrame(tick);
      else resolve();
    };
    requestAnimationFrame(tick);
  });
  const fps = Math.round((frames * 1000) / (performance.now() - t0));
  set('fps', fps >= 50 ? 'ok' : fps >= 30 ? 'warn' : 'fail', `${fps} fps`);
}

// camera test: real permission + resolution
const video = document.getElementById('video');
document.getElementById('check-camera').addEventListener('click', async (e) => {
  e.target.disabled = true;
  set('camera', 'idle', 'requesting…');
  try {
    const t0 = performance.now();
    await startCamera(video);
    set('camera', 'ok', `${video.videoWidth}×${video.videoHeight} in ${Math.round(performance.now() - t0)} ms`);
  } catch (err) {
    set('camera', 'fail', cameraMessage(err));
  }
  e.target.disabled = false;
  runChecks();
});

// model test: load time + backend + one detection
document.getElementById('check-model').addEventListener('click', async (e) => {
  e.target.disabled = true;
  set('model', 'idle', 'loading…');
  try {
    const { model, loadTime } = await loadBodyPose();
    await window.ml5.tf?.ready?.();
    const backend = window.ml5.tf?.getBackend?.() ?? '?';
    let text = `loaded in ${loadTime} ms · backend ${backend}`;
    if (video.videoWidth) {
      const t0 = performance.now();
      const poses = await new Promise((resolve) => model.detect(video, resolve));
      text += ` · 1 detection ${Math.round(performance.now() - t0)} ms, ${poses?.length ?? 0} person(s)`;
    } else {
      text += ' · test the camera too for a detection';
    }
    set('model', 'ok', text);
  } catch (err) {
    set('model', 'fail', err.message);
  }
  e.target.disabled = false;
});

runChecks();
