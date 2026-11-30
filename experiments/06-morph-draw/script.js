// 06 · MORPHSVG + DRAWSVG
// Left: a figure seen from far away is rough, dark and spiky (what you imagine
// people think of you). As you come closer it morphs into a soft, warm figure.
// "Distance" is the mouse for now; in the final piece it could be the head-fog
// clarity or how far the visitor leans in (bodyPose head size).
//
// Right: a breathing guide. DrawSVG draws the ring while you breathe in and
// erases it while you breathe out. It can guide the breath gesture from the breath model demo.
//
// What to test: does the morph read as "the same person, seen differently"?
// Which breathing rhythm feels calm, not stressful?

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

// ===================== demo =====================


gsap.registerPlugin(MorphSVGPlugin, DrawSVGPlugin);

// ---------- shapes ----------
// Both shapes are head + shoulders, built from code so they're easy to tweak.

const HEAD = { x: 200, y: 150, r: 70 };

// soft: smooth head and rounded shoulders
const SOFT = [
  `M200,80 C239,80 270,111 270,150 C270,189 239,220 200,220 C161,220 130,189 130,150 C130,111 161,80 200,80 Z`,
  `M200,268 C282,268 345,330 350,480 L50,480 C55,330 118,268 200,268 Z`,
].join(' ');

// rough: spiky head and jagged shoulders (seeded so it looks the same every time)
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
    // follow the shoulder curve, push points in and out
    const t = i / m;
    const x = 40 + t * 320;
    const curve = 480 - Math.sin(t * Math.PI) * 215;
    const y = curve + (i % 2 ? 18 + rand() * 22 : -10 - rand() * 26);
    body.push(`${x.toFixed(1)},${Math.min(480, y).toFixed(1)}`);
  }
  return `M${head.join(' L')} Z M${body.join(' L')} L360,480 L40,480 Z`;
}
const ROUGH = roughShape();

const figure = document.getElementById('figure');
const soft = document.getElementById('figure-soft');
figure.setAttribute('d', ROUGH);
soft.setAttribute('d', SOFT);

function countPoints(d) {
  try {
    const raw = MorphSVGPlugin.stringToRawPath(d);
    return raw.reduce((sum, seg) => sum + Math.round(seg.length / 6), 0);
  } catch {
    return '?';
  }
}

// ---------- morph timeline (progress = distance) ----------

const morph = { type: 'linear', distance: 0, auto: false };
let tl;

function buildMorph() {
  const p = tl ? tl.progress() : 0;
  tl?.kill();
  gsap.set(figure, { attr: { d: ROUGH } });
  tl = gsap
    .timeline({ paused: true })
    .to(figure, { morphSVG: { shape: soft, type: morph.type }, duration: 1, ease: 'none' })
    .to(figure, { fill: '#f2c9a8', duration: 1, ease: 'none' }, 0)
    .fromTo('#figure-svg', { scale: 0.7, filter: 'blur(1.5px)' }, { scale: 1, filter: 'blur(0px)', duration: 1, ease: 'none' }, 0)
    .to('#glow-shape', { opacity: 1, duration: 0.6, ease: 'none' }, 0.4)
    .to('#distance-fill', { scaleX: 1, duration: 1, ease: 'none' }, 0);
  tl.progress(p);
}
buildMorph();

// smooth follow: the timeline's progress eases toward the target distance
const progressTo = gsap.quickTo(tl, 'progress', { duration: 0.7, ease: 'power2.out' });
let progressToFn = progressTo;
function setDistance(v) {
  morph.distance = gsap.utils.clamp(0, 1, v);
  progressToFn(morph.distance);
}

const figureArea = document.getElementById('figure-area');
figureArea.addEventListener('pointermove', (e) => {
  if (morph.auto) return;
  const r = figureArea.getBoundingClientRect();
  setDistance((e.clientX - r.left) / r.width);
});

const captions = ['far away', 'getting closer', 'almost there', 'oh, it’s just them'];
const caption = document.getElementById('figure-caption');

let autoTween;
function toggleAuto() {
  morph.auto = !morph.auto;
  autoTween?.kill();
  if (morph.auto) {
    const o = { v: morph.distance };
    autoTween = gsap.to(o, { v: 1, duration: 3, ease: 'sine.inOut', repeat: -1, yoyo: true, repeatDelay: 0.8, onUpdate: () => setDistance(o.v) });
  }
}

// ---------- breathing guide (DrawSVG) ----------

const PATTERNS = {
  '4-2-6': [
    { label: 'breathe in', secs: 4, draw: 1, core: 1 },
    { label: 'hold', secs: 2, draw: 1, core: 1 },
    { label: 'breathe out', secs: 6, draw: 0, core: 0 },
  ],
  'box 4-4-4-4': [
    { label: 'breathe in', secs: 4, draw: 1, core: 1 },
    { label: 'hold', secs: 4, draw: 1, core: 1 },
    { label: 'breathe out', secs: 4, draw: 0, core: 0 },
    { label: 'hold', secs: 4, draw: 0, core: 0 },
  ],
};
const breath = { pattern: '4-2-6', phase: '', phaseIndex: 0, phaseStart: 0, phaseSecs: 0, value: 0, cycles: 0, speed: 1, paused: false };
let breathTl;

const label = document.getElementById('breath-label');
const count = document.getElementById('breath-count');

function buildBreath() {
  breathTl?.kill();
  const phases = PATTERNS[breath.pattern];
  gsap.set('#ring', { drawSVG: '0% 0%' });
  gsap.set('#core', { scale: 0.6, transformOrigin: '50% 50%' });
  breath.value = 0;
  const v = { value: 0 };

  breathTl = gsap.timeline({ repeat: -1, onRepeat: () => breath.cycles++ });
  breathTl.timeScale(breath.speed);
  phases.forEach((ph, i) => {
    breathTl.call(() => {
      breath.phase = ph.label;
      breath.phaseIndex = i;
      breath.phaseSecs = ph.secs;
      breath.phaseStart = breathTl.time();
      gsap.fromTo(label, { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: 0.5 });
      label.textContent = ph.label;
    });
    const ease = ph.label === 'hold' ? 'none' : 'sine.inOut';
    // breathing out erases the ring from its start, so it "unwinds"
    const draw = ph.draw ? '0% 100%' : ph.label === 'hold' ? '100% 100%' : '100% 100%';
    breathTl
      .to('#ring', { drawSVG: draw, duration: ph.secs, ease }, '>')
      .to('#core', { scale: ph.core ? 1 : 0.6, opacity: ph.core ? 0.22 : 0.12, duration: ph.secs, ease }, '<')
      .to(v, { value: ph.draw, duration: ph.secs, ease, onUpdate: () => (breath.value = v.value) }, '<');
  });
  // after a full cycle the erased ring is at "100% 100%": jump it back to the start invisibly
  breathTl.set('#ring', { drawSVG: '0% 0%' });
  if (breath.paused) breathTl.pause();
}
buildBreath();

// ---------- keys ----------

window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if (key === 'arrowright') setDistance(morph.distance + 0.1);
  if (key === 'arrowleft') setDistance(morph.distance - 0.1);
  if (key === 'p') toggleAuto();
  if (key === 't') {
    morph.type = morph.type === 'linear' ? 'rotational' : 'linear';
    buildMorph();
    progressToFn = gsap.quickTo(tl, 'progress', { duration: 0.7, ease: 'power2.out' });
  }
  if (key === ' ') {
    e.preventDefault();
    breath.paused = !breath.paused;
    breath.paused ? breathTl.pause() : breathTl.play();
  }
  if (key === 'b') {
    const names = Object.keys(PATTERNS);
    breath.pattern = names[(names.indexOf(breath.pattern) + 1) % names.length];
    breath.cycles = 0;
    buildBreath();
  }
  if (key === '[' || key === ']') {
    breath.speed = gsap.utils.clamp(0.5, 2, +(breath.speed + (key === ']' ? 0.25 : -0.25)).toFixed(2));
    breathTl.timeScale(breath.speed);
  }
});

// ---------- panel ----------

const hud = createHud(
  document.getElementById('hud'),
  '06 · MorphSVG + DrawSVG',
  `mouse / <kbd>←</kbd> <kbd>→</kbd> distance <kbd>P</kbd> auto approach<br>
   <kbd>T</kbd> morph type (linear / rotational)<br>
   <kbd>Space</kbd> pause breath <kbd>B</kbd> pattern <kbd>[</kbd> <kbd>]</kbd> speed<br>
   <kbd>Tab</kbd> hide`
);
const fps = new Fps();
const pts = { rough: countPoints(ROUGH), soft: countPoints(SOFT) };

gsap.ticker.add(() => {
  const p = tl.progress();
  caption.textContent = captions[Math.min(captions.length - 1, Math.floor(p * captions.length))];

  const total = PATTERNS[breath.pattern].reduce((s, ph) => s + ph.secs, 0);
  const left = Math.max(0, breath.phaseSecs - (breathTl.time() - breath.phaseStart));
  count.textContent = breath.paused ? 'paused' : Math.ceil(left) || '';

  hud.set('distance (input)', morph.auto ? `${morph.distance.toFixed(2)} (auto)` : morph.distance.toFixed(2));
  hud.set('morph progress', `${Math.round(p * 100)}%`);
  hud.set('morph type', morph.type);
  hud.set('points rough → soft', `${pts.rough} → ${pts.soft}`);
  hud.set('breath pattern', breath.pattern);
  hud.set('breath phase', breath.paused ? `${breath.phase} (paused)` : `${breath.phase} · ${left.toFixed(1)}s left`);
  hud.set('ring drawn', `${Math.round(breath.value * 100)}%`);
  hud.set('cycle length', `${(total / breath.speed).toFixed(1)} s`);
  hud.set('speed', `${breath.speed}×`);
  hud.set('cycles done', breath.cycles);
  hud.set('fps', fps.tick());
});
