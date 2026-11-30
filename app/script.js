// APP SKELETON · one script, no build step.
// The page text lives in content.js (loaded before this file).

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

// ===================== helpers: coverFit =====================

function coverFit(srcW, srcH, dstW, dstH) {
  const s = Math.max(dstW / srcW, dstH / srcH);
  return { s, w: srcW * s, h: srcH * s, x: (dstW - srcW * s) / 2, y: (dstH - srcH * s) / 2 };
}

// ===================== helpers: bodyPose =====================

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

// ===================== state =====================

// One central state for the whole application.
// Everything that can change lives here; UI parts subscribe and react.
// Nothing else keeps its own copy of "where are we" or "what failed".

const PHASES = ['intro', 'starting', 'experience', 'error', 'end'];

const initialState = {
  phase: 'intro', // intro → starting → experience (→ error) → end
  inputMode: null, // 'camera' | 'mouse'
  camera: 'idle', // idle | requesting | granted | denied | unavailable | lost
  model: 'idle', // idle | loading | ready | failed
  modelLoadMs: null,
  chapter: null, // id of the section in view
  interactionInView: null, // id of the interaction currently on screen
  signals: { closeness: 0, openness: 0, breath: 0 }, // 0–1, smoothed
  tracking: 'none', // none | tracking | no-body | partial
  paused: false, // tab hidden: detection paused
  error: null, // { message, recoverable }
  notice: null, // short non-blocking message
  debug: false,
};

function createStore(initial) {
  let state = initial;
  const listeners = new Set();
  return {
    get: () => state,
    set(patch) {
      const prev = state;
      state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) };
      listeners.forEach((fn) => fn(state, prev));
    },
    // fn(state, prev) runs on every change; return value unsubscribes
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    // run fn only when the selected value changes
    watch(select, fn) {
      let last = select(state);
      return this.subscribe((s) => {
        const next = select(s);
        if (next !== last) {
          const before = last;
          last = next;
          fn(next, before, s);
        }
      });
    },
  };
}

const store = createStore(initialState);

// handy in the console: __store.get()
window.__store = store;

// ===================== input: camera + bodyPose =====================

// Camera + bodyPose input. Writes smoothed signals and tracking status into the store.
// The signal maths is the same as experiment 08.


const RANGES = {
  closeness: [0.18, 0.42],
  openness: [1.1, 3.0],
  breath: [-1.6, 0.4],
};
const SMOOTH = 0.15;

let model = null;
let bodyVideo = null;
const raw = { closeness: 0, openness: 0, breath: 0 };

const norm = (v, [min, max]) => Math.max(0, Math.min(1, (v - min) / (max - min)));

function onPoses(poses) {
  const k = poses?.[0]?.keypoints;
  if (!k) {
    if (store.get().tracking !== 'no-body') store.set({ tracking: 'no-body' });
    return;
  }
  const ls = k[KP.leftShoulder];
  const rs = k[KP.rightShoulder];
  const lw = k[KP.leftWrist];
  const rw = k[KP.rightWrist];
  if (ls.confidence < 0.3 || rs.confidence < 0.3) {
    if (store.get().tracking !== 'no-body') store.set({ tracking: 'no-body' });
    return;
  }
  const sw = Math.hypot(ls.x - rs.x, ls.y - rs.y);
  raw.closeness = norm(sw / bodyVideo.videoWidth, RANGES.closeness);
  const handsOk = lw.confidence > 0.2 && rw.confidence > 0.2;
  if (handsOk) {
    raw.openness = norm(Math.abs(lw.x - rw.x) / sw, RANGES.openness);
    raw.breath = norm(((ls.y + rs.y) / 2 - (lw.y + rw.y) / 2) / sw, RANGES.breath);
  }
  const tracking = handsOk ? 'tracking' : 'partial';
  if (store.get().tracking !== tracking) store.set({ tracking });
}

// smoothing runs every frame (called from main loop), detections arrive less often
function updateBodySignals() {
  const s = store.get().signals;
  const next = {};
  let changed = false;
  for (const key of Object.keys(raw)) {
    next[key] = s[key] + (raw[key] - s[key]) * SMOOTH;
    if (Math.abs(next[key] - s[key]) > 0.0005) changed = true;
  }
  if (changed) store.set({ signals: next });
}

async function startBody(videoEl) {
  bodyVideo = videoEl;
  store.set({ camera: 'requesting' });
  try {
    await startCamera(bodyVideo, { onEnded: onCameraLost });
  } catch (err) {
    store.set({ camera: err.code === 'denied' ? 'denied' : 'unavailable' });
    throw new Error(cameraMessage(err));
  }
  store.set({ camera: 'granted', model: 'loading' });
  try {
    const loaded = await loadBodyPose();
    model = loaded.model;
    store.set({ model: 'ready', modelLoadMs: loaded.loadTime });
  } catch (err) {
    store.set({ model: 'failed' });
    throw err;
  }
  model.detectStart(bodyVideo, onPoses);
}

function pauseBody(paused) {
  if (!model) return;
  if (paused) model.detectStop();
  else model.detectStart(bodyVideo, onPoses);
}

function stopBody() {
  model?.detectStop?.();
  bodyVideo?.srcObject?.getTracks?.().forEach((t) => t.stop());
}

function onCameraLost() {
  model?.detectStop?.();
  store.set({ camera: 'lost', inputMode: 'mouse', tracking: 'none', notice: 'The camera stopped. Switched to mouse.' });
}

// ===================== input: mouse fallback =====================

// Mouse / keyboard fallback, so the whole experience works without a camera.
//   mouse x → closeness, mouse y → openness, hold mouse button or Space → breath


const target = { closeness: 0.2, openness: 0.2, breath: 0 };
let holding = false;

function startMouse() {
  window.addEventListener('pointermove', (e) => {
    target.closeness = e.clientX / innerWidth;
    target.openness = 1 - e.clientY / innerHeight;
  });
  window.addEventListener('pointerdown', () => (holding = true));
  window.addEventListener('pointerup', () => (holding = false));
  window.addEventListener('keydown', (e) => {
    if (e.key === ' ' && store.get().inputMode === 'mouse') {
      e.preventDefault();
      holding = true;
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.key === ' ') holding = false;
  });
}

function updateMouseSignals() {
  target.breath += ((holding ? 1 : 0) - target.breath) * 0.02;
  const s = store.get().signals;
  const next = {};
  let changed = false;
  for (const key of Object.keys(target)) {
    next[key] = s[key] + (target[key] - s[key]) * 0.15;
    if (Math.abs(next[key] - s[key]) > 0.0005) changed = true;
  }
  if (changed) store.set({ signals: next });
}

// ===================== rendering the script =====================

// Renders the script (content.js) into the page.
// Placeholders are outlined boxes: amber = scroll animation, teal = interaction.
// Swap a placeholder for the real thing from the demos when you build it.
// Interactions are only marked for now; nothing is locked behind them.


const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

const COLUMNS = {
  column: ['center'],
  split: ['left', 'right'],
  split3: ['left', 'center', 'right'],
};
const DEFAULT_SIDE = { column: 'center', split: 'left', split3: 'center' };

function previewList(lines) {
  if (!lines?.length) return '';
  return `<ul class="preview">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`;
}

// ---------- real visuals (clock, spiral, phone) ----------

function clockSvg() {
  let ticks = '';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ticks += `<line x1="${(Math.sin(a) * 88).toFixed(1)}" y1="${(-Math.cos(a) * 88).toFixed(1)}" x2="${(Math.sin(a) * 96).toFixed(1)}" y2="${(-Math.cos(a) * 96).toFixed(1)}"/>`;
  }
  return `
    <svg class="clock" viewBox="-110 -110 220 220" aria-hidden="true">
      <circle r="100" class="face"/>
      <g class="ticks">${ticks}</g>
      <line class="hour" x1="0" y1="10" x2="0" y2="-50"/>
      <line class="minute" x1="0" y1="14" x2="0" y2="-80"/>
      <circle r="4" class="pin"/>
    </svg>
    <p class="clock-time">23:00</p>
    <p class="clock-line">&nbsp;</p>`;
}

const SPIRAL_WORDS = 20;
function spiralHtml() {
  let words = '';
  for (let i = 0; i < SPIRAL_WORDS; i++) words += '<span class="spiral-word">what if</span>';
  return `<div class="spiral-stage"><span class="spiral-seed">what if</span>${words}</div>`;
}

function phoneHtml(block) {
  // the message is shown a third revealed: the state after the first breath
  const chars = [...block.message];
  const cut = Math.round(chars.length / 3);
  const shown = esc(chars.slice(0, cut).join(''));
  const hidden = esc(chars.slice(cut).join(''));
  return `
    <div class="phone">
      <div class="phone-top"><span>them</span><span>08:41</span></div>
      <div class="phone-msg"><span class="shown">${shown}</span><span class="veiled">${hidden}</span></div>
      <div class="phone-breath">
        <svg viewBox="-40 -40 80 80" aria-hidden="true"><circle r="30" class="track"/><circle r="30" class="ring" pathLength="100" stroke-dasharray="33 100"/></svg>
        <span>breath 1 / 3</span>
      </div>
    </div>`;
}

function renderVisual(block) {
  const inner = block.kind === 'clock' ? clockSvg() : block.kind === 'spiral' ? spiralHtml() : phoneHtml(block);
  const isInteraction = block.explains === 'interaction';
  return `
    <div class="visual visual-${block.kind}">${inner}</div>
    <div class="box ${isInteraction ? 'interaction' : 'anim'} compact">
      <p class="box-head"><span class="tag">${isInteraction ? 'interaction' : 'animation'}</span></p>
      <h3>${esc(block.name)}</h3>
      <p class="src">${esc(block.source)}</p>
      <p class="desc">${esc(block.desc)}</p>
    </div>`;
}

function renderBlock(block) {
  const el = document.createElement('div');
  el.className = `block block-${block.type}`;
  const reveal = block.revealAfter ? `<span class="tag reveal">appears after ${esc(block.revealAfter)}</span>` : '';
  if (block.type === 'p') {
    el.innerHTML = `${reveal ? `<p class="reveal-line">${reveal}</p>` : ''}<p class="${block.className ?? ''}">${esc(block.text)}</p>`;
  }
  if (block.type === 'note') {
    el.innerHTML = `<p class="note"><span class="tag">animation</span> ${esc(block.text)} <span class="src">${esc(block.source)}</span></p>`;
  }
  if (block.type === 'visual') {
    el.dataset.visual = block.kind;
    el.innerHTML = renderVisual(block);
  }
  if (block.type === 'anim') {
    el.classList.add(`size-${block.size ?? 'medium'}`);
    el.innerHTML = `
      <div class="box anim">
        <p class="box-head"><span class="tag">animation</span>${block.size === 'pinned' ? '<span class="tag pin">pinned</span>' : ''}${reveal}</p>
        <h3>${esc(block.name)}</h3>
        <p class="src">${esc(block.source)}</p>
        <p class="desc">${esc(block.desc)}</p>
        ${previewList(block.preview)}
      </div>`;
  }
  if (block.type === 'interaction') {
    el.dataset.interaction = block.id;
    el.innerHTML = `
      <div class="box interaction${block.compact ? ' compact' : ''}">
        <p class="box-head"><span class="tag">interaction</span></p>
        <h3>${esc(block.name)}</h3>
        <p class="src">${esc(block.source)}</p>
        <p class="desc">${esc(block.desc)}</p>
        ${previewList(block.preview)}
      </div>`;
  }
  return el;
}

// Builds the page. Returns the interaction blocks so main.js can show their signal.
function renderContent(container) {
  container.innerHTML = '';
  const interactions = []; // { id, def, el }
  const visuals = []; // { def, el, sectionEl }
  for (const [i, section] of SECTIONS.entries()) {
    const sectionEl = document.createElement('section');
    sectionEl.className = 'chapter';
    sectionEl.id = `chapter-${section.id}`;
    sectionEl.dataset.id = section.id;
    sectionEl.innerHTML = `<header class="chapter-head"><p class="chapter-num">${String(i + 1).padStart(2, '0')}</p><h2>${esc(section.title)}</h2></header>`;

    const parts = section.parts ?? [{ layout: section.layout ?? 'column', blocks: section.blocks }];
    for (const part of parts) {
      const layout = part.layout ?? 'column';
      const partEl = document.createElement('div');
      partEl.className = `part layout-${layout}`;
      const cols = Object.fromEntries(
        COLUMNS[layout].map((side) => {
          const col = document.createElement('div');
          col.className = `col col-${side}`;
          partEl.append(col);
          return [side, col];
        })
      );
      for (const def of part.blocks) {
        const el = renderBlock(def);
        (cols[def.side] ?? cols[DEFAULT_SIDE[layout]]).append(el);
        if (def.type === 'interaction') interactions.push({ id: def.id, def, el });
        if (def.type === 'visual') visuals.push({ def, el, sectionEl });
      }
      sectionEl.append(partEl);
    }
    // the widest layout in a section sets its width
    const widest = parts.some((p) => p.layout === 'split3') ? 'split3' : parts.some((p) => p.layout === 'split') ? 'split' : 'column';
    sectionEl.classList.add(`width-${widest}`);
    container.append(sectionEl);
  }
  return { interactions, visuals };
}

// Placeholder for the real scroll animations: text and boxes fade up as they enter
function buildScrollAnimations(ScrollTrigger, { onSection, onInteraction }) {
  document.querySelectorAll('.chapter').forEach((section) => {
    ScrollTrigger.create({
      trigger: section,
      start: 'top center',
      end: 'bottom center',
      onToggle: (self) => self.isActive && onSection(section.dataset.id),
    });
  });
  document.querySelectorAll('.block').forEach((el) => {
    gsap.from(el, {
      opacity: 0,
      y: 24,
      duration: 0.8,
      ease: 'power2.out',
      scrollTrigger: { trigger: el, start: 'top 85%', toggleActions: 'play none none reverse' },
    });
    if (el.dataset.interaction) {
      ScrollTrigger.create({
        trigger: el,
        start: 'top 75%',
        end: 'bottom 25%',
        onToggle: (self) => onInteraction(el.dataset.interaction, self.isActive),
      });
    }
  });
}

// ---------- scroll animations for the real visuals ----------
// Both are scrubbed over their section: scrolling through the section plays them.

function buildVisualAnimations(ScrollTrigger, visuals) {
  for (const { def, el, sectionEl } of visuals) {
    if (def.kind === 'clock') {
      const hour = el.querySelector('.hour');
      const minute = el.querySelector('.minute');
      const timeEl = el.querySelector('.clock-time');
      const lineEl = el.querySelector('.clock-line');
      const toMin = (t) => {
        const [h, m] = t.split(':').map(Number);
        return (h < 12 ? h + 24 : h) * 60 + m;
      };
      const start = 23 * 60;
      const end = toMin('03:12');
      const draw = (p) => {
        const m = start + (end - start) * p;
        minute.setAttribute('transform', `rotate(${(m % 60) * 6})`);
        hour.setAttribute('transform', `rotate(${((m / 60) % 12) * 30})`);
        const hh = Math.floor(m / 60) % 24;
        timeEl.textContent = `${String(hh).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`;
        const current = [...(def.lines ?? [])].reverse().find(([t]) => toMin(t) <= m);
        lineEl.textContent = current ? current[1] : '\u00a0';
        el.querySelector('.visual').style.setProperty('--night', p.toFixed(3));
      };
      draw(0);
      ScrollTrigger.create({ trigger: sectionEl, start: 'top 60%', end: 'bottom 60%', scrub: true, onUpdate: (self) => draw(self.progress) });
    }
    if (def.kind === 'spiral') {
      const words = [...el.querySelectorAll('.spiral-word')];
      const stage = el.querySelector('.spiral-stage');
      const tl = gsap.timeline({
        scrollTrigger: { trigger: sectionEl, start: 'top 60%', end: 'bottom 60%', scrub: 0.5, invalidateOnRefresh: true },
      });
      tl.from(el.querySelector('.spiral-seed'), { scale: 0.6, opacity: 0, duration: 0.3 }).fromTo(
        words,
        { x: 0, y: 0, opacity: 0, scale: 0.4 },
        {
          // golden-angle spiral, growing outwards
          x: (i) => Math.cos(i * 2.4) * (0.06 + i * 0.021) * stage.offsetWidth,
          y: (i) => Math.sin(i * 2.4) * (0.06 + i * 0.021) * stage.offsetHeight,
          rotation: (i) => ((i * 37) % 40) - 20,
          opacity: (i) => 0.35 + ((i * 13) % 10) / 16,
          scale: (i) => 0.75 + ((i * 7) % 10) / 14,
          stagger: 0.04,
          duration: 0.6,
          ease: 'power2.out',
        }
      );
    }
  }
}

// ===================== main =====================

// APP SKELETON
// Flow: intro → starting (camera + model) → experience (the script) → end
//                       ↘ error (with retry / continue without camera)
// The script is in content.js. Interactions are only marked where they'll go.
// All of it runs off one store (state.js).


gsap.registerPlugin(ScrollTrigger);

const $ = (s) => document.querySelector(s);
const video = $('#video');
let page = null; // { interactions } from renderContent

// ---------- actions ----------

async function startWithCamera() {
  store.set({ phase: 'starting', inputMode: 'camera', error: null });
  try {
    await startBody(video);
    enterExperience();
  } catch (err) {
    store.set({ phase: 'error', error: { message: err.message, recoverable: true } });
  }
}

function startWithMouse(notice = null) {
  store.set({ inputMode: 'mouse', error: null, notice });
  enterExperience();
}

function enterExperience() {
  store.set({ phase: 'experience' });
  if (page) return;
  page = renderContent($('#chapters'));
  buildScrollAnimations(ScrollTrigger, {
    onSection: (id) => store.set({ chapter: id }),
    onInteraction: (id, inView) => {
      if (inView) store.set({ interactionInView: id });
      else if (store.get().interactionInView === id) store.set({ interactionInView: null });
    },
  });
  buildVisualAnimations(ScrollTrigger, page.visuals);
  ScrollTrigger.refresh();
  window.scrollTo(0, 0);
}

// ---------- reactions to state ----------

store.watch(
  (s) => s.phase,
  (phase, before) => {
    document.body.dataset.phase = phase;
    document.querySelectorAll('.screen').forEach((el) => el.classList.toggle('show', el.dataset.screen === phase));
    if (phase === 'experience' && before !== 'end') gsap.fromTo('#chapters', { opacity: 0 }, { opacity: 1, duration: 1 });
  }
);

store.subscribe((s) => {
  if (s.phase !== 'starting') return;
  $('#step-camera').textContent = { idle: '…', requesting: 'waiting for permission…', granted: '✓', denied: '✗ blocked', unavailable: '✗ not available' }[s.camera] ?? s.camera;
  $('#step-model').textContent = { idle: '…', loading: 'loading…', ready: `✓ ${s.modelLoadMs} ms`, failed: '✗ failed' }[s.model] ?? s.model;
});

store.watch(
  (s) => s.error,
  (error) => {
    if (error) $('#error-message').textContent = error.message;
  }
);

store.watch(
  (s) => s.notice,
  (notice) => {
    if (!notice) return;
    const el = $('#toast');
    el.textContent = notice;
    gsap.killTweensOf(el);
    gsap.fromTo(el, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.4 });
    gsap.to(el, { opacity: 0, duration: 0.6, delay: 4, onComplete: () => store.set({ notice: null }) });
  }
);

store.subscribe((s) => {
  const badge = $('#badge');
  if (s.phase !== 'experience' && s.phase !== 'end') return;
  const label = s.inputMode === 'camera' ? `camera · ${s.paused ? 'paused' : s.tracking}` : 'mouse';
  if (badge.textContent !== label) badge.textContent = label;
  badge.dataset.ok = s.inputMode === 'mouse' || s.tracking === 'tracking' ? 'yes' : 'no';
});

document.addEventListener('visibilitychange', () => {
  const paused = document.hidden;
  store.set({ paused });
  if (store.get().inputMode === 'camera') pauseBody(paused);
});

store.subscribe((s) => {
  $('#debug').hidden = !s.debug;
  if (!s.debug) return;
  const view = { ...s, signals: Object.fromEntries(Object.entries(s.signals).map(([k, v]) => [k, +v.toFixed(2)])) };
  $('#debug pre').textContent = JSON.stringify(view, null, 2);
});

// ---------- loop ----------

gsap.ticker.add(() => {
  const s = store.get();
  if (s.phase !== 'experience' && s.phase !== 'end') return;
  if (s.inputMode === 'camera') updateBodySignals();
  else updateMouseSignals();
});

// ---------- wiring ----------

$('#start-camera').addEventListener('click', startWithCamera);
$('#start-mouse').addEventListener('click', () => startWithMouse());
$('#retry').addEventListener('click', startWithCamera);
$('#continue-mouse').addEventListener('click', () => startWithMouse('Continuing without camera.'));
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey) return;
  const key = e.key.toLowerCase();
  if (key === 'd') store.set({ debug: !store.get().debug });
});

startMouse();
document.body.dataset.phase = 'intro';
