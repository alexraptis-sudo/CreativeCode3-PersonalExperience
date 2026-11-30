// 05 · SPLITTEXT + SCRAMBLETEXT
// SplitText breaks the anxious monologue into words and letters, so each one
// can move on its own. Three ways a thought can feel:
//   1 spiral  → words fly apart and keep jittering (racing thoughts)
//   2 pile up → words fall and stack on the floor (thoughts weighing you down)
//   3 fog     → letters blur and drift (can't think clearly)
//   0 settle  → everything goes back to calm, readable text
//
// ScrambleText turns an assumption into what actually happened:
// the text scrambles, then resolves into reality.
//
// What to test: which effect matches which chapter? How fast should they be?
// Later, an ML value (head-fog clarity, breath) can replace the keys (see demo 07).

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


gsap.registerPlugin(SplitText, ScrambleTextPlugin);

const PAIRS = [
  { assumption: 'they’re ignoring me', reality: 'they were asleep' },
  { assumption: 'everyone thinks I’m weird', reality: 'nobody was paying attention' },
  { assumption: 'I ruined the presentation', reality: 'the teacher said it was good' },
  { assumption: 'she’s mad at me', reality: 'she had a rough day' },
];

const state = {
  effect: 'calm',
  auto: false,
  splitMs: null,
  fontsReady: false,
  scrambles: 0,
  next: 0,
};

let split;
let effectTweens = [];

// ---------- SplitText ----------

async function setupSplit() {
  // Splitting before fonts load can measure the wrong widths
  await document.fonts.ready;
  state.fontsReady = true;
  const t0 = performance.now();
  split = SplitText.create('#monologue', {
    type: 'words,chars',
    wordsClass: 'word',
    charsClass: 'char',
  });
  state.splitMs = (performance.now() - t0).toFixed(1);
  console.log(`[05] split into ${split.words.length} words, ${split.chars.length} chars`);

  // entrance: letters appear one by one
  gsap.from(split.chars, { opacity: 0, y: 8, duration: 0.5, stagger: 0.008, ease: 'power2.out' });
}

function killEffect() {
  effectTweens.forEach((t) => t.kill());
  effectTweens = [];
}

function settle() {
  killEffect();
  state.effect = 'settle';
  effectTweens.push(
    gsap.to(split.words, { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1, duration: 1.2, ease: 'power3.inOut', stagger: { each: 0.01, from: 'random' } }),
    gsap.to(split.chars, {
      x: 0, y: 0, opacity: 1, filter: 'blur(0px)', duration: 1.2, ease: 'power2.inOut',
      onComplete: () => (state.effect = 'calm'),
    })
  );
}

function spiral() {
  killEffect();
  state.effect = 'spiral';
  const r = gsap.utils.random;
  effectTweens.push(
    gsap.to(split.words, {
      x: () => r(-0.25, 0.25) * window.innerWidth,
      y: () => r(-0.16, 0.18) * window.innerHeight, // stay inside the thoughts area
      rotation: () => r(-35, 35),
      scale: () => r(0.7, 1.5),
      duration: 1.4,
      ease: 'expo.out',
      stagger: { each: 0.015, from: 'center' },
      onComplete: () => {
        // keep them restless
        effectTweens.push(
          gsap.to(split.words, {
            x: '+=random(-14, 14)',
            y: '+=random(-10, 10)',
            rotation: '+=random(-6, 6)',
            duration: 0.35,
            ease: 'sine.inOut',
            repeat: -1,
            yoyo: true,
            repeatRefresh: true,
            stagger: { each: 0.02, from: 'random' },
          })
        );
      },
    })
  );
}

function pileUp() {
  killEffect();
  state.effect = 'pile up';
  // reset first so measurements are of the original layout
  gsap.set(split.words, { x: 0, y: 0, rotation: 0, scale: 1 });
  gsap.set(split.chars, { x: 0, y: 0, filter: 'blur(0px)', opacity: 1 });

  const floor = window.innerHeight * 0.62; // above the ScrambleText area
  const pileWidth = Math.min(window.innerWidth * 0.6, 820);
  const left0 = (window.innerWidth - pileWidth) / 2;
  const rowH = 38;
  let cx = left0;
  let row = 0;
  const targets = split.words.map((w) => {
    const rect = w.getBoundingClientRect();
    if (cx + rect.width > left0 + pileWidth) {
      cx = left0 + (row % 2 ? 0 : 20);
      row++;
    }
    const tx = cx - rect.left;
    const ty = floor - row * rowH - rect.bottom;
    cx += rect.width + 6;
    return { tx, ty, rot: gsap.utils.random(-8, 8) };
  });

  effectTweens.push(
    gsap.to(split.words, {
      x: (i) => targets[i].tx,
      y: (i) => targets[i].ty,
      rotation: (i) => targets[i].rot,
      duration: 1.1,
      ease: 'bounce.out',
      stagger: { each: 0.035, from: 'end' },
    })
  );
}

function fog() {
  killEffect();
  state.effect = 'fog';
  const r = gsap.utils.random;
  effectTweens.push(
    gsap.to(split.words, { x: 0, y: 0, rotation: 0, scale: 1, duration: 0.8 }),
    gsap.to(split.chars, {
      filter: () => `blur(${r(2, 7)}px)`,
      opacity: () => r(0.08, 0.5),
      x: () => r(-24, 24),
      y: () => r(-16, 16),
      duration: 2.2,
      ease: 'sine.inOut',
      stagger: { each: 0.004, from: 'random' },
      onComplete: () => {
        effectTweens.push(
          gsap.to(split.chars, {
            x: '+=random(-10, 10)',
            y: '+=random(-8, 8)',
            duration: 2,
            ease: 'sine.inOut',
            repeat: -1,
            yoyo: true,
            repeatRefresh: true,
          })
        );
      },
    })
  );
}

// auto-cycle through the effects
let autoTimer;
function toggleAuto() {
  state.auto = !state.auto;
  clearInterval(autoTimer);
  if (!state.auto) return;
  const seq = [spiral, pileUp, fog, settle];
  let i = 0;
  const step = () => seq[i++ % seq.length]();
  step();
  autoTimer = setInterval(step, 3500);
}

// ---------- ScrambleText ----------

const list = document.getElementById('pairs');
const items = PAIRS.map((pair, i) => {
  const li = document.createElement('li');
  li.innerHTML = '<span class="tag">assumption</span><span class="line"></span>';
  li.querySelector('.line').textContent = pair.assumption;
  li.dataset.state = 'assumption';
  li.addEventListener('click', () => scramble(i));
  list.append(li);
  return li;
});

function scramble(i) {
  const li = items[i];
  const pair = PAIRS[i];
  const toReality = li.dataset.state === 'assumption';
  const line = li.querySelector('.line');
  const tag = li.querySelector('.tag');
  gsap.killTweensOf(line);
  li.dataset.state = toReality ? 'reality' : 'assumption';
  tag.textContent = toReality ? 'reality' : 'assumption';
  li.classList.toggle('real', toReality);
  state.scrambles++;
  gsap.to(line, {
    duration: 1.6,
    scrambleText: {
      text: toReality ? pair.reality : pair.assumption,
      chars: 'lowerCase',
      revealDelay: 0.4,
      speed: 0.4,
      newClass: toReality ? 'new' : 'old',
    },
    ease: 'none',
  });
  state.next = (i + 1) % items.length;
  markNext();
}

function markNext() {
  items.forEach((li, i) => li.classList.toggle('next', i === state.next));
}
markNext();

// ---------- keys ----------

window.addEventListener('keydown', (e) => {
  if (!split) return;
  const key = e.key.toLowerCase();
  if (key === '1') spiral();
  if (key === '2') pileUp();
  if (key === '3') fog();
  if (key === '0') settle();
  if (key === 'a') toggleAuto();
  if (key === 'enter') scramble(state.next);
  if (key === ' ') {
    e.preventDefault();
    items.forEach((_, i) => scramble(i));
  }
});

// ---------- panel ----------

const hud = createHud(
  document.getElementById('hud'),
  '05 · SplitText + ScrambleText',
  `<kbd>1</kbd> spiral <kbd>2</kbd> pile up <kbd>3</kbd> fog <kbd>0</kbd> settle<br>
   <kbd>A</kbd> auto-cycle effects<br>
   <kbd>Enter</kbd> / click: scramble a line <kbd>Space</kbd> all<br>
   <kbd>Tab</kbd> hide`
);
const fps = new Fps();

gsap.ticker.add(() => {
  const real = items.filter((li) => li.dataset.state === 'reality').length;
  const activeTweens = split ? gsap.globalTimeline.getChildren(true, true, false).filter((t) => t.isActive()).length : 0;
  hud.set('fonts ready', state.fontsReady ? 'yes' : 'waiting…');
  hud.set('split', split ? `${split.words.length} words · ${split.chars.length} chars` : '…');
  hud.set('split time', state.splitMs ? `${state.splitMs} ms` : '…');
  hud.set('effect', state.effect);
  hud.set('auto-cycle', state.auto ? 'on' : 'off');
  hud.set('active tweens', activeTweens);
  hud.set('lines resolved', `${real} / ${items.length} to reality`);
  hud.set('scrambles', state.scrambles);
  hud.set('fps', fps.tick());
});

setupSplit();
