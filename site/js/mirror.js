// 07 · Remnants: you, in fog, with the eyes coming back.
// You're drawn as a dithered ASCII figure (your webcam, like demo 01), fading out at the edges:
// no frame, just you. Fog drifts around your head, and the eyes from chapter 02 slowly gather
// around you, all of them looking at you, whether you look at the screen or not.
// Then the red line: "But I remind to ground myself." Rub your hand across your face, once or
// twice (clear your head, rub your eyes): the fog clears and the eyes close.
//
// Models: faceMesh first (to find your face, so the figure and the fog sit around it), then
// handPose for the rub. main.js switches between them; only one runs at a time.
// Mouse: move the mouse back and forth over the face.

const MirrorScene = (() => {
  const params = {
    eyeSize: 11, // px, font size of the eyes
    firstEye: 1.5, // s before the first eye
    spawnEvery: 0.9, // s between eyes
    maxEyes: 10,
    promptAfter: 0.8, // s after the last eye before the red line
    font: 10, // px, font size of the figure
    lineH: 8, // px between rows of the figure
    sharpen: 1.7, // how much the edges are boosted
    // the rub: how far your hand has to move across your face, in face widths
    rubHalf: 0.8, // → the fog thins
    rubDone: 1.6, // → the fog is gone, the eyes close
  };

  const C = {
    ink: '#24231f', // the figure, dark on the light page
    fog: '#9a958a',
    eye: '#4d4a44',
    iris: '#141416',
    red: '#b3241c',
    cue: '#3e3b35',
  };
  // light → heavy; on a light page, dark parts of the image get heavy characters
  const RAMP = ' .:-=+*#%@';
  const FOG_RAMP = ' .·:~≈'; // light, wispy
  const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

  let canvas;
  let ctx;
  let video;
  let textEl;
  let tempo = () => 1;
  let onWantHands = () => {};
  let onPrompt = () => {};
  let onCleared = () => {};
  let W = 0;
  let H = 0;

  const state = {
    running: false,
    input: 'face', // 'face' = camera, 'mouse' = no camera
    handInput: 'hand', // 'hand' | 'mouse' (if handPose isn't there)
    phase: 'fog', // 'fog' → 'rub' → 'clear'
    t: 0,
    spawnAcc: 0,
    lastEyeAt: 0,
    rub: 0, // face widths your hand has moved across your face
    fog: 0, // 0..1, how thick the fog is
    figure: 0, // 0..1: the figure fades in once your face has been found (so it never starts at a wrong size)
  };

  // ---------- where you are ----------
  // the figure lives in this box on the right; the face is in video pixels
  const box = { x: 0, y: 0, w: 0, h: 0 };
  const face = { cx: 0.5, cy: 0.42, w: 0.26, h: 0.36, known: false }; // in 0..1 of the video

  function layout() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = innerWidth;
    H = innerHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    box.w = Math.round(Math.min(780, W * 0.52));
    box.h = Math.round(H * 0.96);
    box.x = Math.round(Math.max(W * 0.4, W * 0.67 - box.w / 2)); // never under the text
    box.y = Math.round(H * 0.5 - box.h / 2);
    slots = makeSlots();
  }

  // the face, from faceMesh (EyesScene keeps the latest points), as fractions of the video
  function updateFace(any = false) {
    if (state.input !== 'face' || !video.videoWidth) return;
    const f = EyesScene.face();
    if (!f.pts || (!any && performance.now() - f.lastSeen > 500)) return;
    const k = f.pts;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const left = k[234].x / vw;
    const right = k[454].x / vw;
    const top = k[10].y / vh;
    const chin = k[152].y / vh;
    const target = { cx: (left + right) / 2, cy: (top + chin) / 2, w: Math.abs(right - left), h: Math.abs(chin - top) };
    const s = face.known ? 0.15 : 1;
    for (const key of ['cx', 'cy', 'w', 'h']) face[key] += (target[key] - face[key]) * s;
    face.known = true;
  }

  // video fraction → screen px inside the box (mirrored, like a mirror)
  function toScreen(fx, fy) {
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 480;
    const fit = coverFit(vw, vh, box.w, box.h);
    return [box.x + box.w - (fit.x + fx * vw * fit.s), box.y + fit.y + fy * vh * fit.s];
  }

  // ---------- the figure ----------
  const sample = document.createElement('canvas');
  const sctx = sample.getContext('2d', { willReadFrequently: true });
  let lum = new Float32Array(0);
  let blur = new Float32Array(0);
  const levels = { lo: 0, hi: 1 };

  function readFigure(cols, rows, t) {
    if (sample.width !== cols || sample.height !== rows) {
      sample.width = cols;
      sample.height = rows;
    }
    // drawn in the box's own pixel space, scaled down to one pixel per character
    sctx.setTransform(cols / box.w, 0, 0, rows / box.h, 0, 0);
    const live = state.input === 'face' && video && video.readyState >= 2 && video.videoWidth;
    if (live) {
      const fit = coverFit(video.videoWidth, video.videoHeight, box.w, box.h);
      sctx.translate(box.w, 0);
      sctx.scale(-1, 1);
      sctx.drawImage(video, fit.x, fit.y, fit.w, fit.h);
    } else {
      silhouette(box.w, box.h, t);
    }
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    const data = sctx.getImageData(0, 0, cols, rows).data;
    const n = cols * rows;
    if (lum.length !== n) {
      lum = new Float32Array(n);
      blur = new Float32Array(n);
    }
    let lo = 1;
    let hi = 0;
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const l = (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) / 255;
      lum[i] = l;
      if (l < lo) lo = l;
      if (l > hi) hi = l;
    }
    levels.lo += (lo - levels.lo) * 0.1;
    levels.hi += (hi - levels.hi) * 0.1;
    const range = Math.max(0.15, levels.hi - levels.lo);
    for (let i = 0; i < n; i++) lum[i] = Math.min(1, Math.max(0, (lum[i] - levels.lo) / range));
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        let sum = 0;
        let c = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= rows) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= cols) continue;
            sum += lum[yy * cols + xx];
            c++;
          }
        }
        blur[y * cols + x] = sum / c;
      }
    }
    for (let i = 0; i < n; i++) {
      let l = lum[i] + (lum[i] - blur[i]) * params.sharpen;
      l = Math.min(1, Math.max(0, l));
      lum[i] = l * l * (3 - 2 * l);
    }
  }

  // without a camera: a soft head and shoulders, dark on light, swaying a little
  function silhouette(w, h, t) {
    sctx.fillStyle = '#fff';
    sctx.fillRect(0, 0, w, h);
    const sway = Math.sin(t * 0.7) * w * 0.02;
    const shape = (x, y, r, a) => {
      const g = sctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(0,0,0,${a})`);
      g.addColorStop(0.7, `rgba(0,0,0,${a * 0.7})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      sctx.fillStyle = g;
      sctx.fillRect(0, 0, w, h);
    };
    shape(w / 2 + sway, h * 0.42, w * 0.2, 0.9);
    shape(w / 2 + sway * 0.5, h * 1.02, w * 0.5, 0.85);
  }

  // smooth drifting noise for the fog, about -1..1
  function noise(x, y, t) {
    return (
      Math.sin(x * 0.23 + t * 0.5) * 0.5 +
      Math.sin(y * 0.19 - t * 0.37 + x * 0.05) * 0.5 +
      Math.sin((x + y) * 0.11 + t * 0.27) * 0.6 +
      Math.sin(x * 0.07 - y * 0.13 + t * 0.21) * 0.8
    ) / 2.4;
  }

  function drawFigure(t) {
    ctx.font = `600 ${params.font}px ui-monospace, 'SF Mono', Menlo, monospace`;
    const cw = ctx.measureText('M').width;
    const cols = Math.floor(box.w / cw);
    const rows = Math.floor(box.h / params.lineH);
    const ch = box.h / rows;
    readFigure(cols, rows, t);

    // where the head is, in grid cells
    const [hx, hy] = toScreen(face.cx, face.cy);
    const [hx2] = toScreen(face.cx + face.w / 2, face.cy);
    const headR = Math.max(30, Math.abs(hx2 - hx)); // half the face width, in px
    const gx = (hx - box.x) / cw;
    const gy = (hy - box.y) / ch;
    const rx = headR / cw;
    const ry = (headR * 1.3) / ch;

    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    const figure = [];
    const fogLines = [];
    for (let y = 0; y < rows; y++) {
      let line = '';
      let fogLine = '';
      for (let x = 0; x < cols; x++) {
        // the outline of you: a soft oval around head and shoulders, fading out
        const mx = (x - gx) / (rx * 2.6);
        const my = (y - gy - ry * 1.2) / (ry * 2.9);
        const m = Math.max(0, 1 - Math.hypot(mx, my));
        const edge = Math.min(1, m * 3);
        // the fog: thick around the head, thinner further out, drifting
        const fx = (x - gx) / (rx * 2.2);
        const fy = (y - gy) / (ry * 1.9);
        const env = Math.max(0, 1 - Math.hypot(fx, fy));
        const fogV = state.fog * (env * 1.05 + noise(x, y, t) * 0.55 * Math.min(1, env * 2.5)) - 0.18; // wispy, with gaps
        if (fogV > 0.08) {
          line += ' ';
          fogLine += FOG_RAMP[Math.min(FOG_RAMP.length - 1, 1 + Math.floor(fogV * (FOG_RAMP.length - 1) * 1.3))];
          continue;
        }
        fogLine += ' ';
        const dark = (1 - lum[y * cols + x]) * edge;
        const v = dark + (BAYER4[(y & 3) * 4 + (x & 3)] - 0.5) * 0.12;
        line += v < 0.1 ? ' ' : RAMP[Math.max(0, Math.min(RAMP.length - 1, Math.round(v * (RAMP.length - 1))))];
      }
      figure.push(line);
      fogLines.push(fogLine);
    }
    const ox = box.x + (box.w - cols * cw) / 2;
    ctx.fillStyle = C.ink;
    ctx.globalAlpha = state.figure;
    figure.forEach((l, y) => ctx.fillText(l, ox, box.y + y * ch));
    ctx.globalAlpha = 1;
    if (state.fog > 0.01) {
      ctx.fillStyle = C.fog;
      fogLines.forEach((l, y) => ctx.fillText(l, ox, box.y + y * ch));
    }
    head = { x: hx, y: hy, r: headR };
  }
  let head = { x: 0, y: 0, r: 40 };

  // ---------- the eyes around you ----------
  let slots = [];
  let eyes = [];
  let charW = 6.6;
  let textBox = null;

  // places around the figure (not on it, not on the text, not off-screen), in a random order
  function makeSlots() {
    ctx.font = `600 ${params.eyeSize}px ui-monospace, 'SF Mono', Menlo, monospace`;
    charW = ctx.measureText('M').width;
    const ew = charW * 19;
    const eh = params.eyeSize * 7;
    if (textEl) {
      const sb = textEl.closest('section').getBoundingClientRect();
      const r = textEl.getBoundingClientRect();
      textBox = { left: r.left - sb.left, right: r.right - sb.left, top: r.top - sb.top, bottom: r.bottom - sb.top };
    }
    // around the head and shoulders: an oval ring, plus a wider one
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h * 0.42;
    const out = [];
    for (const [rx, ry, n] of [[box.w * 0.44, box.h * 0.36, 12], [box.w * 0.64, box.h * 0.44, 16]]) {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + 0.15;
        const x = cx + Math.cos(a) * rx;
        const y = cy + Math.sin(a) * ry;
        if (y > box.y + box.h * 0.62) continue; // not over the shoulders
        if (x - ew / 2 < 8 || x + ew / 2 > W - 8 || y - eh / 2 < 8 || y + eh / 2 > H - 34) continue;
        const tb = textBox;
        if (tb && x + ew / 2 > tb.left - 24 && x - ew / 2 < tb.right + 24 && y + eh / 2 > tb.top - 24 && y - eh / 2 < tb.bottom + 60) continue;
        if (out.some((o) => Math.abs(o.x - x) < ew + 6 && Math.abs(o.y - y) < eh + 8)) continue;
        out.push({ x, y });
      }
    }
    return out.sort(() => Math.random() - 0.5).slice(0, params.maxEyes);
  }

  function spawnEye() {
    const s = slots[eyes.length];
    if (!s) return false;
    const e = { x: s.x, y: s.y, alpha: 0, open: 0, px: 0, py: 0, red: Math.random() < 0.3, wobble: Math.random() * 10 };
    eyes.push(e);
    gsap.to(e, { alpha: 1, open: 1, duration: 1.2 * tempo(), ease: 'power2.out' }); // slowly
    return true;
  }

  function drawEyes() {
    const size = params.eyeSize;
    ctx.font = `600 ${size}px ui-monospace, 'SF Mono', Menlo, monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (const e of eyes) {
      if (e.alpha <= 0.01) continue;
      // every eye looks at you (at your head), and follows it
      const dx = head.x - e.x;
      const dy = head.y - e.y;
      const d = Math.hypot(dx, dy) || 1;
      e.px += ((dx / d) * 0.42 - e.px) * 0.1;
      e.py += ((dy / d) * 0.45 - e.py) * 0.1;
      const { rows, iris } = EyesScene.eyeRows(e);
      const x0 = e.x - (rows[0].length * charW) / 2;
      const y0 = e.y - ((rows.length - 1) * size) / 2;
      ctx.globalAlpha = e.alpha;
      ctx.fillStyle = C.eye;
      rows.forEach((row, i) => ctx.fillText(row, x0, y0 + i * size));
      ctx.fillStyle = e.red ? C.red : C.iris;
      iris.forEach((row, i) => ctx.fillText(row, x0, y0 + i * size));
    }
    ctx.globalAlpha = 1;
  }

  // ---------- the rub ----------
  // Your hand moving across your face (the palm or any fingertip inside the face area) adds up,
  // measured in face widths. Small tracking jitter and big jumps don't count.
  const hand = { prev: null, lastSeen: 0 };
  const mouse = { x: -1, y: -1, prev: null };

  function onHands(results) {
    if (!state.running || state.phase !== 'rub' || state.handInput !== 'hand' || !video.videoWidth) return;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    // the face area, a bit bigger than the face
    const fx0 = (face.cx - face.w * 0.75) * vw;
    const fx1 = (face.cx + face.w * 0.75) * vw;
    const fy0 = (face.cy - face.h * 0.7) * vh;
    const fy1 = (face.cy + face.h * 0.7) * vh;
    const fw = face.w * vw;
    let best = null;
    for (const r of results ?? []) {
      const k = r.keypoints;
      if (!k || k.length < 21) continue;
      // the point of the hand that's on the face: the palm, or else the fingertips
      const pts = [[(k[0].x + k[5].x + k[9].x + k[13].x + k[17].x) / 5, (k[0].y + k[5].y + k[9].y + k[13].y + k[17].y) / 5], ...[4, 8, 12, 16, 20].map((i) => [k[i].x, k[i].y])];
      const on = pts.filter(([x, y]) => x > fx0 && x < fx1 && y > fy0 && y < fy1);
      if (on.length) {
        best = [on.reduce((s, p) => s + p[0], 0) / on.length, on.reduce((s, p) => s + p[1], 0) / on.length];
        break;
      }
    }
    if (!best) {
      hand.prev = null;
      return;
    }
    if (hand.prev && performance.now() - hand.lastSeen < 250) {
      const moved = Math.hypot(best[0] - hand.prev[0], best[1] - hand.prev[1]) / fw;
      if (moved > 0.015 && moved < 0.6) addRub(moved);
    }
    hand.prev = best;
    hand.lastSeen = performance.now();
  }

  function mouseRub() {
    if (state.phase !== 'rub' || state.handInput !== 'mouse') return;
    const inside = Math.hypot(mouse.x - head.x, (mouse.y - head.y) / 1.3) < head.r * 1.3;
    if (inside && mouse.prev) {
      const moved = Math.hypot(mouse.x - mouse.prev[0], mouse.y - mouse.prev[1]) / (head.r * 2);
      if (moved > 0.01 && moved < 0.8) addRub(moved);
    }
    mouse.prev = inside ? [mouse.x, mouse.y] : null;
  }

  function addRub(amount) {
    const before = state.rub;
    state.rub += amount;
    // the fog doesn't follow your hand: it thins once, then it's gone
    if (before < params.rubHalf && state.rub >= params.rubHalf) gsap.to(state, { fog: 0.5, duration: 1.4 * tempo(), ease: 'sine.inOut' });
    if (state.rub >= params.rubDone) clear();
  }

  function clear() {
    if (state.phase === 'clear') return;
    state.phase = 'clear';
    gsap.killTweensOf(state, 'fog');
    gsap.to(state, { fog: 0, duration: 2 * tempo(), ease: 'sine.inOut' });
    // the eyes close, one by one
    eyes.forEach((e, i) => {
      gsap.killTweensOf(e);
      gsap.to(e, { open: 0, duration: 0.4 * tempo(), delay: (0.5 + i * 0.15) * tempo(), ease: 'power2.in' });
      gsap.to(e, { alpha: 0, duration: 0.7 * tempo(), delay: (0.9 + i * 0.15) * tempo() });
    });
    onCleared((1.4 + eyes.length * 0.15) * tempo());
  }

  function drawCue(text) {
    if (!textBox) return;
    ctx.font = `13px ui-monospace, 'SF Mono', Menlo, monospace`;
    ctx.fillStyle = C.cue;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.globalAlpha = 0.45 + 0.35 * Math.sin(state.t * 2.5);
    ctx.fillText(`→ ${text}`, textBox.left, textBox.bottom + 28);
    ctx.globalAlpha = 1;
  }

  // ---------- the loop ----------
  function render(time, deltaMs) {
    const dt = Math.min(0.05, deltaMs / 1000) / tempo();
    state.t += dt;
    updateFace();
    // show the figure once we know where your face is (or after a moment, if it's not found)
    if (state.figure < 1 && (face.known || state.input !== 'face' || state.t > 2.5)) state.figure = Math.min(1, state.figure + dt * 1.5);
    mouseRub();

    if (state.phase === 'fog') {
      // the eyes come slowly, whatever you do
      if (state.t > params.firstEye) {
        state.spawnAcc += dt;
        if (state.spawnAcc >= params.spawnEvery) {
          state.spawnAcc = 0;
          if (spawnEye()) state.lastEyeAt = state.t;
        }
      }
      if (eyes.length >= slots.length && state.t - state.lastEyeAt > params.promptAfter) {
        state.phase = 'rub';
        onPrompt();
        onWantHands();
      }
    }

    ctx.clearRect(0, 0, W, H);
    drawFigure(state.t);
    drawEyes();
    if (state.phase === 'rub') drawCue(state.handInput === 'mouse' ? 'move the mouse back and forth over your face' : 'rub your hand across your face');
  }

  function reset() {
    eyes.forEach((e) => gsap.killTweensOf(e));
    gsap.killTweensOf(state);
    eyes = [];
    hand.prev = null;
    Object.assign(state, { phase: 'fog', t: 0, spawnAcc: 0, lastEyeAt: 0, rub: 0, fog: 0, figure: 0 });
  }

  return {
    init({ canvas: c, text, video: v, getTempo, wantHands, prompt, cleared }) {
      canvas = c;
      ctx = canvas.getContext('2d');
      video = v;
      textEl = text;
      tempo = getTempo ?? tempo;
      onWantHands = wantHands ?? onWantHands;
      onPrompt = prompt ?? onPrompt;
      onCleared = cleared ?? onCleared;
      window.addEventListener('pointermove', (e) => {
        mouse.x = e.clientX;
        mouse.y = e.clientY;
      });
      window.addEventListener('resize', () => state.running && layout());
    },
    onHands,
    setInput(kind) {
      state.input = kind === 'mouse' ? 'mouse' : 'face';
      state.handInput = kind === 'mouse' ? 'mouse' : 'hand';
    },
    setHandInput(kind) {
      state.handInput = kind;
    },
    start() {
      if (state.running) return;
      if (state.phase !== 'clear') reset();
      // start from where your face was last seen (in 02), so the figure has the right size at once
      face.known = false;
      updateFace(true);
      layout();
      if (state.phase === 'fog') gsap.to(state, { fog: 1, duration: 2.5 * tempo(), ease: 'sine.inOut' }); // the fog rolls in
      state.running = true;
      gsap.ticker.add(render);
    },
    stop() {
      state.running = false;
      gsap.ticker.remove(render);
    },
    reset,
    get phase() {
      return state.phase;
    },
  };
})();
