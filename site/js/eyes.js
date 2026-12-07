// Chapter 02 · It builds slow.
// The story appears line by line while you look at the screen. On the lines marked `trigger`
// the story waits, ASCII eyes gather around the text, and after a moment the line scrambles
// into a red prompt picked at random ("someone behind you is watching", "look away"…). With lots
// of eyes it spells it out: LOOK AWAY LOOK AWAY LOOK AWAY. Look away to check and it all resets;
// look back and the next line appears. (From experiments/11-builds-slow, timed for the video.)
//
// faceMesh as a simple eye tracker: where the irises sit between the corners of the eyes, and
// which way the head is turned. Mouse fallback: keeping the mouse still = looking (reading);
// moving it for a few seconds = looking away.

const EyesScene = (() => {
  // timings for a ~22 s run through this chapter (multiplied by the tempo in main.js)
  const params = {
    storyPerSecond: 0.06, // how fast the story moves on while you look (1 = all of it)
    firstEyeAfter: 1.6, // seconds of looking before the first eye shows up
    spawnRate: 0.6, // eyes per second at first...
    spawnRamp: 0.25, // ...and how much faster it gets every second you keep looking
    maxEyes: 34,
    readTime: 1.4, // seconds a new story line stays readable before it can turn into a prompt...
    readPerChar: 0.045, // ...plus this much per character, so longer lines get longer
    awayAfter: 0.2, // seconds of looking away before it counts
    gazeLimit: 0.16, // how far the irises can move off-centre and still count as looking
    turnLimit: 0.22, // how far the head can turn and still count as looking
    lookAwayAfter: 3, // mouse: seconds of moving it before it counts as looking away
    eyeSize: 11, // px (font size of the eye characters)
    fadeIn: 0.8, // seconds for an eye to appear
    closeTime: 0.4, // seconds to close once you look away
    redShare: 0.4, // share of eyes with a red iris
    look: 'dark',
  };
  const LOOKS = {
    dark: { bg: '#0b0b0d', fg: '#e6e4dd', eye: '#9a9892', pupil: '#e6e4dd', accent: '#ff2a1f', dim: '#4a4946', mid: '#8a8882' },
  };

  const PROMPT_POOL = [
    'are they looking?',
    'check if they’re looking',
    'are they watching?',
    'someone behind you is watching',
    'who’s looking at me',
    'look back at them',
    'look away',
  ];
  const PROMPT_STEPS = [5, 9, 13, 17]; // the first prompt waits until a few eyes have gathered
  // with this many eyes on screen it stops being subtle
  const FINAL_AT = 22;
  const FINAL_PROMPT = 'LOOK AWAY LOOK AWAY LOOK AWAY';

  let LINES = []; // set in init() from content.js

  const state = {
    input: 'face', // 'face' | 'mouse'
    growth: 0,
    watching: true,
    awayFor: 0,
    lookingFor: 0,
    triggerFor: 0, // seconds you've been looking at the current trigger line (the eyes build up from 0)
    checked: false,
    done: new Set(),
    running: false,
  };
  const eye = { found: false, gazeX: 0, gazeY: 0, turn: 0, open: 1, base: { gazeX: 0, gazeY: 0, turn: 0 }, lastSeen: 0, pts: null };
  try {
    Object.assign(eye.base, JSON.parse(localStorage.getItem('overthinking-eye-cal') || '{}'));
  } catch {
    // fine
  }
  let lastMouseMove = 0;
  let moveStart = 0; // when the current stretch of moving the mouse began
  const cursor = { x: -1, y: -1, seen: false };
  window.addEventListener('pointermove', (e) => {
    const now = performance.now();
    if (now - lastMouseMove > 600) moveStart = now; // a new stretch of moving
    lastMouseMove = now;
    cursor.x = e.clientX;
    cursor.y = e.clientY;
    cursor.seen = true;
  });

  // landmark numbers (MediaPipe face mesh, with refineLandmarks)
  const F = {
    rIris: 468, lIris: 473,
    rOuter: 33, rInner: 133, rTop: 159, rBottom: 145,
    lInner: 362, lOuter: 263, lTop: 386, lBottom: 374,
    nose: 1, faceLeft: 234, faceRight: 454,
  };
  
  function onFaces(faces) {
    const k = faces[0]?.keypoints;
    if (!k || k.length < 478) {
      eye.found = false;
      return;
    }
    const p = (i) => k[i];
    // where the iris sits between the eye corners (0.5 = middle), for both eyes
    const ratioX = (iris, a, b) => (p(iris).x - p(a).x) / (p(b).x - p(a).x || 1);
    const ratioY = (iris, top, bottom) => (p(iris).y - p(top).y) / (p(bottom).y - p(top).y || 1);
    const gx = (ratioX(F.rIris, F.rOuter, F.rInner) + ratioX(F.lIris, F.lInner, F.lOuter)) / 2 - 0.5;
    const gy = (ratioY(F.rIris, F.rTop, F.rBottom) + ratioY(F.lIris, F.lTop, F.lBottom)) / 2 - 0.5;
    // eyes open: lid distance compared to eye width
    const open =
      (Math.abs(p(F.rBottom).y - p(F.rTop).y) / Math.abs(p(F.rInner).x - p(F.rOuter).x || 1) +
        Math.abs(p(F.lBottom).y - p(F.lTop).y) / Math.abs(p(F.lOuter).x - p(F.lInner).x || 1)) / 2;
    // head turn: where the nose sits between the sides of the face (0 = straight)
    const turn = ((p(F.nose).x - p(F.faceLeft).x) / (p(F.faceRight).x - p(F.faceLeft).x || 1) - 0.5) * 2;
    const k1 = 0.35; // smoothing
    eye.gazeX += (gx - eye.gazeX) * k1;
    eye.gazeY += (gy - eye.gazeY) * k1;
    eye.turn += (turn - eye.turn) * k1;
    eye.open += (open - eye.open) * k1;
    eye.found = true;
    eye.lastSeen = performance.now();
    eye.pts = k;
  }

  // C: "this is me looking at the screen"
  function calibrate() {
    eye.base = { gazeX: eye.gazeX, gazeY: eye.gazeY, turn: eye.turn };
    try {
      localStorage.setItem('overthinking-eye-cal', JSON.stringify(eye.base));
    } catch {
      // fine
    }
  }

  function isWatching(now) {
    // mouse: still = you're reading (looking); only moving it for a while counts as looking away,
    // so the eyes don't leave the moment you nudge it
    if (state.input === 'mouse') return !(now - lastMouseMove < 600 && now - moveStart >= params.lookAwayAfter * 1000);
    if (!eye.found || now - eye.lastSeen > 400) return false; // no face: you looked away
    if (eye.open < 0.12) return false; // eyes closed
    if (Math.abs(eye.turn - eye.base.turn) > params.turnLimit) return false; // head turned away
    if (Math.abs(eye.gazeX - eye.base.gazeX) > params.gazeLimit) return false; // eyes to the side
    if (Math.abs(eye.gazeY - eye.base.gazeY) > params.gazeLimit * 1.4) return false; // eyes up / down
    return true;
  }

  // ---------- the story lines ----------
  let canvas;
  let ctx;
  let linesEl;
  let lineEls = [];
  let shown = 0;
  let lineShownAt = 0; // when the newest line appeared
  function updateLines() {
    while (shown < LINES.length && state.growth >= LINES[shown].at) {
      // a new line only appears while you're looking: you come back and it's there
      gsap.to(lineEls[shown], { opacity: 1, y: 0, duration: 1.2 * tempo(), ease: 'power2.out', delay: shown < 2 ? 0.3 + shown * 0.8 : 0 });
      lineShownAt = performance.now() + (shown < 2 ? (0.3 + shown * 0.8) * 1000 : 0);
      // older lines dim (the text, not its background, so they stay readable over the noise)
      // (slowly, and only after a moment, so you can finish reading the line before)
      lineEls.slice(0, shown).forEach((el, i) => i !== promptLine && gsap.to(el, { color: i < shown - 2 ? LOOKS[params.look].dim : LOOKS[params.look].mid, duration: 2.5 * tempo(), delay: 1.8 * tempo() }));
      shown++;
    }
  }

  // ---------- ASCII eyes ----------
  // Each eye is a small grid of characters (EYE_COLS × EYE_ROWS), shaded like the reference:
  // an almond shape with brighter lid lines, a dense iris of heavy characters, a dark pupil
  // with a highlight, a sparse white, and a faint halo of dots around it. The iris moves
  // smoothly inside the eye; closing brings the top lid down over it. Each row is drawn as
  // one string (plus one for the iris), so an eye costs ~14 fillText calls.
  const EYE_COLS = 19;
  const EYE_ROWS = 7;
  const RAMP = " .,:;clodxkO0KXWM"; // light → heavy
  const CHAR_ASPECT = 0.55; // a character is roughly this wide compared to its height
  
  // how heavy the character at (u, v) is, and whether it belongs to the iris
  // u: -1..1 across the eye, v: -1..1 top to bottom; px, py: pupil offset; open: 0..1
  function shadeEye(u, v, px, py, open, seed) {
    const w = Math.max(0, 1 - u * u);
    const top = -0.92 * open * Math.pow(w, 0.75) + 0.6 * (1 - open) * w; // the top lid comes down as it closes
    const bottom = 0.6 * Math.pow(w, 0.9);
    const inside = v > top && v < bottom;
    const dTop = Math.abs(v - top);
    const dBottom = Math.abs(v - bottom);
    // lid lines: the top one heavier (lashes), the bottom one lighter
    if (w > 0.02 && dTop < 0.16) return [0.55 + 0.35 * w * (1 - dTop / 0.16), false];
    if (w > 0.02 && dBottom < 0.13 && open > 0.08) return [0.3 + 0.25 * w * (1 - dBottom / 0.13), false];
    if (!inside) {
      // a faint halo of dots around the eye
      const halo = Math.min(Math.abs(v - top), Math.abs(v - bottom), Math.max(0, Math.abs(u) - 1) * 3);
      const h = Math.sin(u * 91.7 + v * 47.3 + seed) * 43758.5453;
      return halo < 0.45 && h - Math.floor(h) < 0.35 ? [0.08, false] : [0, false];
    }
    // iris + pupil
    const du = (u - px) / 0.42;
    const dv = ((v - py) * CHAR_ASPECT * 2.2) / 0.42;
    const d = Math.hypot(du, dv);
    if (d < 1) {
      if (d < 0.36) {
        // pupil: dark, with a small highlight up and to the side
        if (Math.hypot(du + 0.12, dv + 0.12) < 0.13) return [0.6, true];
        return [0, true];
      }
      const ring = 1 - Math.abs(d - 0.68) / 0.32; // heaviest in the middle of the iris
      return [0.6 + 0.4 * ring, true];
    }
    // the white: sparse
    return [0.06 + 0.06 * (1 - Math.abs(u)), false];
  }
  
  function eyeRows(e) {
    const rows = [];
    const iris = [];
    for (let r = 0; r < EYE_ROWS; r++) {
      let line = '';
      let irisLine = '';
      const v = ((r + 0.5) / EYE_ROWS) * 2 - 1;
      for (let c = 0; c < EYE_COLS; c++) {
        const u = ((c + 0.5) / EYE_COLS) * 2 - 1;
        const [val, isIris] = shadeEye(u, v, e.px, e.py, e.open, e.wobble);
        const ch = val <= 0.02 ? ' ' : RAMP[Math.min(RAMP.length - 1, Math.max(1, Math.round(val * (RAMP.length - 1))))];
        if (isIris) {
          line += ' ';
          irisLine += ch;
        } else {
          line += ch;
          irisLine += ' ';
        }
      }
      rows.push(line);
      iris.push(irisLine);
    }
    return { rows, iris };
  }
  
  let eyes = []; // { x, y, alpha, open, px, py, target, red, mode, timer }
  
  const textBox = () => linesEl.getBoundingClientRect();
  
  // a new eye somewhere free: not on the text, not on another eye
  function spawn() {
    const size = params.eyeSize;
    const ew = charW * EYE_COLS;
    const eh = size * EYE_ROWS + 22; // room for a thought under it
    const box = textBox();
    for (let tries = 0; tries < 30; tries++) {
      const x = ew / 2 + Math.random() * (W - ew);
      const y = eh / 2 + Math.random() * (H - eh - 24); // room for a thought underneath
      const onText = x > box.left - ew * 0.6 && x < box.right + ew * 0.6 && y > box.top - eh * 0.8 && y < box.bottom + eh * 0.8;
      if (onText) continue;
      if (eyes.some((e) => Math.abs(e.x - x) < ew * 1.1 && Math.abs(e.y - y) < eh * 1.1)) continue;
      eyes.push({
        x, y,
        alpha: 0,
        open: 1,
        px: 0, py: 0,
        target: Math.random() < 0.5 ? 'text' : 'cursor', // what it looks at
        red: Math.random() < params.redShare,
        mode: 'looking', // looking → caught (stares at you) → closing → gone
        timer: 0,
        wobble: Math.random() * 10,
        thought: nextThought(), // a small worry next to some of the eyes (only on lines that have them)
      });
      return;
    }
  }
  
  // the thoughts that pop up with the eyes, in turn, on every other eye
  let thoughtN = 0;
  let thoughtOrder = [];
  function nextThought() {
    const pool = LINES[shown - 1]?.thoughts;
    if (!pool) return null;
    if (eyes.length % 2 === 1) return null;
    if (!thoughtOrder.length) thoughtOrder = [...pool].sort(() => Math.random() - 0.5);
    return thoughtOrder[thoughtN++ % thoughtOrder.length];
  }

  let spawnAcc = 0;
  function updateEyes(dt, time) {
    const box = textBox();
    const textX = box.left + box.width / 2;
    const textY = box.top + box.height / 2;
    const maxOff = 0.42; // how far the iris can move inside the eye (eye units)
  
    if (state.watching && triggerActive()) {
      // looking at the screen during a trigger line: eyes keep coming, slowly at first, then faster
      state.triggerFor += dt;
      if (state.triggerFor > params.firstEyeAfter) {
        spawnAcc += dt * (params.spawnRate + params.spawnRamp * (state.triggerFor - params.firstEyeAfter));
        while (spawnAcc >= 1) {
          spawnAcc -= 1;
          if (eyes.filter((e) => e.mode === 'looking').length < params.maxEyes) spawn();
        }
      }
    } else {
      spawnAcc = 0;
      if (!triggerActive()) state.triggerFor = 0;
    }
  
    // eyes only live on a trigger line you haven't checked yet, and only while you look
    const stay = state.watching && triggerActive();
    for (const e of eyes) {
      e.timer += dt;
      let tx = 0;
      let ty = 0;
      if (stay) {
        // they watch the text, or your cursor; one that was closing opens again
        if (e.mode !== 'looking') {
          e.mode = 'looking';
          e.timer = 0;
        }
        e.alpha = Math.min(1, e.alpha + dt / params.fadeIn);
        e.open = Math.min(1, e.open + dt * 4);
        const aimX = e.target === 'cursor' && cursor.seen ? cursor.x : textX;
        const aimY = e.target === 'cursor' && cursor.seen ? cursor.y : textY;
        const dx = aimX - e.x;
        const dy = aimY - e.y;
        const d = Math.hypot(dx, dy) || 1;
        tx = (dx / d) * maxOff * Math.min(1, d / 200) + Math.sin(time * 1.3 + e.wobble) * 0.03;
        ty = (dy / d) * 0.22 * Math.min(1, d / 200);
      } else {
        // you looked away: they close, one by one, and disappear
        if (e.mode === 'looking') {
          e.mode = 'closing';
          e.timer = -Math.random() * 0.35;
        }
        if (e.timer > 0) {
          e.open = Math.max(0, e.open - dt / params.closeTime);
          if (e.open === 0) e.alpha = Math.max(0, e.alpha - dt / 0.2);
        }
      }
      const k = Math.min(1, dt * 7);
      e.px += (tx - e.px) * k;
      e.py += (ty - e.py) * k;
    }
    eyes = eyes.filter((e) => e.alpha > 0.01 || e.mode === 'looking');
  }
  
  // ---------- prompts: story lines morph into red prompts as the eyes add up ----------
  // only the newest story line is taken over; when a new line arrives the old one goes back to the story
  let promptLine = -1; // which line is showing a prompt (-1 = none)
  let promptStep = -1; // which prompt it shows
  function morphTo(el, text, color) {
    gsap.to(el, { duration: 0.6, scrambleText: { text, chars: '░▒▓/\\|_-=+*#·', speed: 0.8 }, color, ease: 'none', overwrite: true });
  }
  function lineColor(i) {
    const look = LOOKS[params.look];
    return i === shown - 1 ? look.fg : i < shown - 2 ? look.dim : look.mid;
  }
  function restoreLine() {
    if (promptLine < 0) return;
    morphTo(lineEls[promptLine], LINES[promptLine].text, lineColor(promptLine));
    promptLine = -1;
    promptStep = -1;
  }
  // the newest line is a trigger line you haven't checked yet: eyes come, the story waits
  function triggerActive() {
    const i = shown - 1;
    return i >= 0 && LINES[i].trigger && !state.done.has(i);
  }
  function updatePrompts() {
    const n = eyes.filter((e) => e.mode === 'looking' && e.alpha > 0.3).length;
    const step = n >= FINAL_AT ? PROMPT_STEPS.length : PROMPT_STEPS.filter((min) => n >= min).length - 1; // -1 = no prompt
    const newest = shown - 1;
    const readMs = newest >= 0 ? (params.readTime + LINES[newest].text.length * params.readPerChar) * 1000 * tempo() : 0;
    const readable = performance.now() - lineShownAt < readMs;
    if (step < 0 || newest < 0 || !triggerActive()) return restoreLine();
    if (promptLine !== newest) {
      if (readable) return restoreLine(); // give the new line a moment to be read first
      restoreLine();
      promptLine = newest;
    } else if (step === promptStep) {
      return;
    }
    promptStep = step;
    if (step >= PROMPT_STEPS.length) {
      promptText = FINAL_PROMPT; // lots of eyes: spell it out
    } else {
      // a random prompt, never the one that's already showing
      const current = lineEls[newest].textContent;
      const options = PROMPT_POOL.filter((p) => p !== current && p !== promptText);
      promptText = options[Math.floor(Math.random() * options.length)];
    }
    morphTo(lineEls[newest], promptText, LOOKS[params.look].accent);
  }
  let promptText = '';
  
  function drawEyes() {
    const look = LOOKS[params.look];
    const size = params.eyeSize;
    ctx.font = `600 ${size}px ui-monospace, 'SF Mono', Menlo, monospace`;
    charW = ctx.measureText('M').width;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const lh = size; // tight rows, like the reference
    for (const e of eyes) {
      if (e.alpha <= 0.01) continue;
      const { rows, iris } = eyeRows(e);
      const x0 = e.x - (EYE_COLS * charW) / 2;
      const y0 = e.y - ((EYE_ROWS - 1) * lh) / 2;
      ctx.globalAlpha = e.alpha;
      ctx.fillStyle = look.eye;
      rows.forEach((row, i) => ctx.fillText(row, x0, y0 + i * lh));
      // the iris: brighter, and red for some eyes; it stares a bit harder when it's caught
      ctx.fillStyle = e.red ? look.accent : look.pupil;
      iris.forEach((row, i) => ctx.fillText(row, x0, y0 + i * lh));
      if (e.thought) {
        ctx.font = `13px ui-monospace, 'SF Mono', Menlo, monospace`;
        ctx.fillStyle = look.fg;
        ctx.globalAlpha = e.alpha * Math.max(0, e.open) * 0.85;
        ctx.textAlign = 'center';
        const tw = ctx.measureText(e.thought).width;
        const tx = Math.min(W - tw / 2 - 8, Math.max(tw / 2 + 8, e.x));
        ctx.fillText(e.thought, tx, y0 + EYE_ROWS * lh + 6);
        ctx.textAlign = 'left';
        ctx.font = `600 ${size}px ui-monospace, 'SF Mono', Menlo, monospace`;
      }
    }
    ctx.globalAlpha = 1;
  }

  function reset() {
    state.growth = 0;
    state.checked = false;
    state.done.clear();
    state.lookingFor = 0;
    state.triggerFor = 0;
    promptLine = -1;
    promptStep = -1;
    lineEls.forEach((el, i) => (el.textContent = LINES[i].text));
    eyes = [];
    shown = 0;
    gsap.killTweensOf(lineEls);
    gsap.set(lineEls, { opacity: 0, y: 10, color: '' });
  }

  // ---------- canvas ----------
  let W = 0;
  let H = 0;
  let charW = 9;
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function render(time, deltaMs) {
    const dt = Math.min(0.05, deltaMs / 1000) / tempo();
    const now = performance.now();
    const watchingNow = isWatching(now);
    state.awayFor = watchingNow ? 0 : state.awayFor + dt;
    state.watching = state.awayFor < params.awayAfter;
    state.lookingFor = state.watching ? state.lookingFor + dt : 0;
    // a prompt is up: the story waits until you look away to check
    if (!state.watching && promptLine >= 0) {
      state.checked = true;
      state.done.add(promptLine);
    }
    if (state.watching) {
      if (state.checked) {
        // you checked: everything starts over, and the story moves on to the next line
        state.checked = false;
        state.lookingFor = 0;
        if (shown < LINES.length) state.growth = Math.max(state.growth, LINES[shown].at);
      } else if (!triggerActive()) {
        state.growth = Math.min(1, state.growth + params.storyPerSecond * dt);
      }
      updateLines();
    }
    updateEyes(dt, time);
    updatePrompts();
    ctx.clearRect(0, 0, W, H);
    drawEyes();
  }

  let tempo = () => 1;

  return {
    // canvas: the eyes layer; lines: the element the story lines go into
    init({ canvas: c, lines, story, getTempo }) {
      canvas = c;
      ctx = canvas.getContext('2d');
      linesEl = lines;
      tempo = getTempo ?? tempo;
      LINES = story;
      lineEls = LINES.map((l) => {
        const p = document.createElement('p');
        p.textContent = l.text;
        linesEl.append(p);
        gsap.set(p, { opacity: 0, y: 10 });
        return p;
      });
      resize();
      window.addEventListener('resize', resize);
    },
    onFaces,
    calibrate,
    setInput(kind) {
      state.input = kind;
      lastMouseMove = moveStart = 0;
    },
    start() {
      if (state.running) return;
      state.running = true;
      resize();
      lastMouseMove = moveStart = 0;
      gsap.ticker.add(render);
    },
    stop() {
      state.running = false;
      gsap.ticker.remove(render);
    },
    reset,
    // the eye shape, for the eyes around the mirror in 07: { px, py, open, wobble } → { rows, iris }
    eyeRows,
    // the latest face points (video pixels) and when they were seen, for 07
    face: () => ({ pts: eye.pts, lastSeen: eye.lastSeen }),
    // are you looking at the screen right now (face, or the mouse moving)
    isWatching: (now = performance.now()) => isWatching(now),
    // one ASCII eye as text; open: 0..1
    eyeText(open = 1) {
      const r = eyeRows({ px: 0, py: 0, open, wobble: 3 });
      return r.rows.map((l, i) => [...l].map((ch, k) => (r.iris[i][k] !== ' ' ? r.iris[i][k] : ch)).join('')).join('\n');
    },
    get finished() {
      return shown === LINES.length;
    },
  };
})();
