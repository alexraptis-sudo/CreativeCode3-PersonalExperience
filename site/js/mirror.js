// 07 · Remnants: the mirror.
// You look into a mirror (your webcam, drawn as dithered ASCII like demo 01). While you look,
// the eyes from chapter 02 appear all around it, every one of them staring into the mirror:
// glimpses of the old behaviour. Then you place your hand on the mirror: cracks spread while
// you hold it there, it breaks, and the eyes close one by one.
//
// Models: faceMesh while you look (the "are you looking" check from EyesScene), then handPose
// once it's time to touch the mirror. main.js switches between them; only one runs at a time.
// Mouse: moving = looking, holding the button on the mirror = your hand on it.

const MirrorScene = (() => {
  const params = {
    eyeSize: 11, // px, font size of the eyes
    spawnEvery: 0.55, // s between new eyes while you look
    maxEyes: 14,
    handAfter: 0.9, // s after the last eye before asking for your hand
    holdTime: 1.4, // s your hand has to stay on the mirror to break it
    crumbleAfter: 0.8, // s the cracked mirror stays up before it crumbles
    pileKeep: 0.33, // share of the characters that end up in the pile (the rest turns to dust)
    font: 10, // px, font size of the reflection (smaller = sharper)
    lineH: 8, // px between rows of the reflection
    touchSize: 0.32, // palm length / video height: your hand this close to the camera = on the mirror
    sharpen: 1.7, // how much the edges of the reflection are boosted
  };

  // colours: a dark mirror on the light page
  const C = {
    glass: '#17171a',
    ink: '#d9d4c8',
    frame: '#2a2926',
    eye: '#4d4a44',
    iris: '#141416',
    red: '#b3241c',
    cue: '#3e3b35',
    crack: '#efeae0',
  };
  const RAMP = ' .:-=+*#%@';
  const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

  let canvas;
  let ctx;
  let video;
  let textEl;
  let tempo = () => 1;
  let onWantHands = () => {};
  let onBroken = () => {};
  let W = 0;
  let H = 0;

  const state = {
    running: false,
    input: 'face', // 'face' = camera, 'mouse' = no camera (for the reflection and for looking)
    handInput: 'hand', // 'hand' | 'mouse': the mouse if handPose isn't there
    phase: 'look', // 'look' → 'hand' → 'broken'
    t: 0,
    spawnAcc: 0,
    lastEyeAt: 0,
    progress: 0, // 0..1, how long your hand has been on the mirror
    contact: null, // { x, y } where your hand touches
    broken: false,
    crumbling: false,
    crumbleAt: 0,
    glass: 1, // 1 → 0 as the mirror crumbles
  };

  // ---------- the mirror ----------
  const mirror = { x: 0, y: 0, w: 0, h: 0 };
  function layout() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = innerWidth;
    H = innerHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    mirror.w = Math.round(Math.min(340, W * 0.24));
    mirror.h = Math.round(Math.min(H * 0.6, mirror.w * 1.35));
    mirror.x = Math.round(W * 0.64 - mirror.w / 2);
    mirror.y = Math.round(H * 0.5 - mirror.h / 2);
    slots = makeSlots();
  }

  // the webcam, shrunk to one pixel per cell, as brightness 0..1
  const sample = document.createElement('canvas');
  const sctx = sample.getContext('2d', { willReadFrequently: true });
  let lum = new Float32Array(0);
  const levels = { lo: 0, hi: 1 };
  let blur = new Float32Array(0);
  function readMirror(cols, rows, t) {
    if (sample.width !== cols || sample.height !== rows) {
      sample.width = cols;
      sample.height = rows;
    }
    // draw in the mirror's own pixel space, scaled down to one pixel per character, so the
    // image isn't stretched (characters are taller than they're wide) and the hand lines up
    sctx.setTransform(cols / mirror.w, 0, 0, rows / mirror.h, 0, 0);
    const live = state.input === 'face' && video && video.readyState >= 2 && video.videoWidth;
    if (live) {
      const fit = coverFit(video.videoWidth, video.videoHeight, mirror.w, mirror.h);
      sctx.translate(mirror.w, 0);
      sctx.scale(-1, 1); // a mirror is mirrored
      sctx.drawImage(video, fit.x, fit.y, fit.w, fit.h);
    } else {
      silhouette(mirror.w, mirror.h, t);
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
    // auto-levels, so a dark room still gives a full image (from demo 01)
    levels.lo += (lo - levels.lo) * 0.1;
    levels.hi += (hi - levels.hi) * 0.1;
    const range = Math.max(0.15, levels.hi - levels.lo);
    for (let i = 0; i < n; i++) lum[i] = Math.min(1, Math.max(0, (lum[i] - levels.lo) / range));
    // sharpen: boost the difference with the neighbours, so the outline of you reads clearly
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
      lum[i] = l * l * (3 - 2 * l); // more contrast
    }
  }

  // without a camera: a soft head-and-shoulders shape that sways a little
  function silhouette(cols, rows, t) {
    // (cols, rows here are the mirror's size in px; the canvas is already scaled down)
    sctx.fillStyle = '#000';
    sctx.fillRect(0, 0, cols, rows);
    const sway = Math.sin(t * 0.7) * cols * 0.03;
    const g = sctx.createRadialGradient(cols / 2 + sway, rows * 0.38, 0, cols / 2 + sway, rows * 0.38, cols * 0.3);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.75, 'rgba(255,255,255,0.6)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    sctx.fillStyle = g;
    sctx.fillRect(0, 0, cols, rows);
    const s = sctx.createRadialGradient(cols / 2 + sway * 0.5, rows * 1.05, 0, cols / 2 + sway * 0.5, rows * 1.05, cols * 0.55);
    s.addColorStop(0, 'rgba(255,255,255,0.75)');
    s.addColorStop(1, 'rgba(255,255,255,0)');
    sctx.fillStyle = s;
    sctx.fillRect(0, 0, cols, rows);
  }

  // after it breaks: every shard shows its piece of the image a little shifted
  let shards = null; // { cx, cy, rays: [angles], offsets: [{ dx, dy, dim }] }
  let cracks = []; // polylines in screen px, each with the progress at which it appears

  function makeCracks(cx, cy) {
    cracks = [];
    const n = 9;
    const angles = [];
    for (let i = 0; i < n; i++) angles.push((i / n) * Math.PI * 2 + (Math.random() - 0.5) * 0.5);
    angles.sort((a, b) => a - b);
    const reach = Math.hypot(mirror.w, mirror.h);
    angles.forEach((a, i) => {
      const pts = [[cx, cy]];
      let x = cx;
      let y = cy;
      let ang = a;
      const steps = 9;
      for (let s = 1; s <= steps; s++) {
        ang += (Math.random() - 0.5) * 0.35;
        const len = (reach / steps) * (0.7 + Math.random() * 0.6);
        x += Math.cos(ang) * len;
        y += Math.sin(ang) * len;
        pts.push([x, y]);
      }
      cracks.push({ pts, at: (i % 3) * 0.12 });
    });
    // a few short rings around the point of contact
    for (let r = 0; r < 2; r++) {
      const rad = 18 + r * 26 + Math.random() * 8;
      const from = Math.random() * Math.PI * 2;
      const pts = [];
      for (let k = 0; k <= 10; k++) {
        const a = from + (k / 10) * Math.PI * (1.1 + Math.random() * 0.4);
        const rr = rad * (0.9 + Math.random() * 0.2);
        pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
      }
      cracks.push({ pts, at: 0.35 + r * 0.2 });
    }
    shards = {
      cx,
      cy,
      rays: angles,
      offsets: angles.map(() => ({ dx: Math.round((Math.random() - 0.5) * 3), dy: Math.round((Math.random() - 0.5) * 2), dim: 0.55 + Math.random() * 0.45 })),
    };
  }

  function shardAt(px, py) {
    let a = Math.atan2(py - shards.cy, px - shards.cx);
    const rays = shards.rays;
    if (a < rays[0]) a += Math.PI * 2;
    for (let i = rays.length - 1; i >= 0; i--) if (a >= rays[i]) return shards.offsets[i];
    return shards.offsets[0];
  }

  function drawMirror(t) {
    ctx.font = `600 ${params.font}px ui-monospace, 'SF Mono', Menlo, monospace`;
    const cw = ctx.measureText('M').width; // a character's real width, so the rows fill the mirror
    const cols = Math.floor(mirror.w / cw);
    const rows = Math.floor(mirror.h / params.lineH);
    const ch = mirror.h / rows;
    if (!state.broken) readMirror(cols, rows, t); // once broken, the image freezes
    if (state.crumbling) return drawDust();
    // glass
    ctx.fillStyle = C.glass;
    ctx.fillRect(mirror.x, mirror.y, mirror.w, mirror.h);
    grid = { lines: [], ox: 0, cw, ch };
    // the reflection, as dithered ASCII
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillStyle = C.ink;
    const ox = mirror.x + (mirror.w - cols * cw) / 2;
    grid.ox = ox;
    for (let y = 0; y < rows; y++) {
      let line = '';
      for (let x = 0; x < cols; x++) {
        let sx = x;
        let sy = y;
        let dim = 1;
        if (shards) {
          const o = shardAt(ox + x * cw, mirror.y + y * ch);
          sx = Math.min(cols - 1, Math.max(0, x + o.dx));
          sy = Math.min(rows - 1, Math.max(0, y + o.dy));
          dim = o.dim;
        }
        const l = lum[sy * cols + sx] * dim + (BAYER4[(y & 3) * 4 + (x & 3)] - 0.5) * 0.1;
        line += RAMP[Math.max(0, Math.min(RAMP.length - 1, Math.round(l * (RAMP.length - 1))))];
      }
      ctx.fillText(line, ox, mirror.y + y * ch);
      grid.lines.push(line);
    }
    // cracks: they spread while your hand is on it, all of them once it breaks
    const p = state.broken ? 1 : state.progress;
    if (cracks.length && p > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(mirror.x, mirror.y, mirror.w, mirror.h);
      ctx.clip();
      ctx.strokeStyle = C.crack;
      ctx.lineWidth = 1.4;
      ctx.lineJoin = 'round';
      for (const c of cracks) {
        const k = Math.min(1, Math.max(0, (p - c.at) / (1 - c.at)));
        if (k <= 0) continue;
        const n = Math.max(2, Math.ceil(c.pts.length * k));
        ctx.beginPath();
        c.pts.slice(0, n).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
      }
      ctx.restore();
    }
    // the frame
    ctx.strokeStyle = C.frame;
    ctx.lineWidth = 6;
    ctx.strokeRect(mirror.x - 5, mirror.y - 5, mirror.w + 10, mirror.h + 10);
    ctx.lineWidth = 1;
    ctx.strokeRect(mirror.x - 13, mirror.y - 13, mirror.w + 26, mirror.h + 26);
  }

  // ---------- crumbling into a pile of ASCII dust ----------
  // Every character of the broken reflection falls; about a third of them land in a little
  // heap where the bottom of the mirror was (each one slides off if it would sit too high
  // on its neighbours, like sand), the rest fade into dust on the way down.
  let grid = null;
  let dust = [];
  let pile = null; // { left, step, base, heights }

  function crumble() {
    state.crumbling = true;
    gsap.to(state, { glass: 0, duration: 0.5 * tempo() });
    const { lines, ox, cw, ch } = grid;
    const rows = lines.length;
    dust = [];
    lines.forEach((line, r) => {
      for (let c = 0; c < line.length; c++) {
        const chr = line[c];
        if (chr === ' ') continue;
        dust.push({
          x: ox + c * cw,
          y: mirror.y + r * ch,
          c: chr,
          vx: (Math.random() - 0.5) * 40,
          vy: -Math.random() * 40,
          // the bottom goes first, then it gives way upwards
          delay: (1 - r / rows) * 0.7 + Math.random() * 0.45,
          keep: Math.random() < params.pileKeep,
          landed: false,
          alpha: 1,
        });
      }
    });
    const spread = mirror.w * 0.35; // the pile spills out a bit wider than the mirror
    const buckets = Math.ceil((mirror.w + spread * 2) / cw);
    pile = { left: mirror.x - spread, step: cw, rise: ch * 0.55, base: mirror.y + mirror.h + 8, heights: new Array(buckets).fill(0) };
  }

  function updateDust(dt) {
    const g = 1500;
    const hs = pile.heights;
    for (const d of dust) {
      if (d.landed || d.alpha <= 0) continue;
      if (d.delay > 0) {
        d.delay -= dt;
        continue;
      }
      d.vy += g * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (!d.keep) {
        d.alpha -= dt * 1.4; // turns to dust on the way down
        continue;
      }
      let b = Math.max(0, Math.min(hs.length - 1, Math.round((d.x - pile.left) / pile.step)));
      if (d.y < pile.base - (hs[b] + 1) * pile.rise) continue;
      // slide off to a lower neighbour, like sand
      for (let k = 0; k < 6; k++) {
        const l = b > 0 ? hs[b - 1] : Infinity;
        const r = b < hs.length - 1 ? hs[b + 1] : Infinity;
        if (l < hs[b] - 1 && l <= r) b--;
        else if (r < hs[b] - 1) b++;
        else break;
      }
      d.x = pile.left + b * pile.step;
      d.y = pile.base - (hs[b] + 1) * pile.rise;
      hs[b]++;
      d.landed = true;
    }
  }

  function drawDust() {
    // the glass and the frame fade away
    if (state.glass > 0.01) {
      ctx.globalAlpha = state.glass;
      ctx.fillStyle = C.glass;
      ctx.fillRect(mirror.x, mirror.y, mirror.w, mirror.h);
      ctx.strokeStyle = C.frame;
      ctx.lineWidth = 6;
      ctx.strokeRect(mirror.x - 5, mirror.y - 5, mirror.w + 10, mirror.h + 10);
      ctx.lineWidth = 1;
      ctx.strokeRect(mirror.x - 13, mirror.y - 13, mirror.w + 26, mirror.h + 26);
    }
    ctx.font = `600 ${params.font}px ui-monospace, 'SF Mono', Menlo, monospace`;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    for (const d of dust) {
      if (d.alpha <= 0) continue;
      // light on the dark glass, dark on the page once the glass is gone
      ctx.fillStyle = d.landed || state.glass < 0.5 ? C.frame : C.ink;
      ctx.globalAlpha = Math.max(0, d.alpha);
      ctx.fillText(d.c, d.x, d.y);
    }
    ctx.globalAlpha = 1;
  }

  // ---------- the eyes around it ----------
  let slots = [];
  let eyes = []; // { x, y, alpha, open, px, py, red, wobble }
  let charW = 6.6;

  // places around the mirror (two rectangular rings, so no eye ever touches the frame),
  // not on the text, not off-screen, in a random order
  let textBox = null;
  function makeSlots() {
    ctx.font = `600 ${params.eyeSize}px ui-monospace, 'SF Mono', Menlo, monospace`;
    charW = ctx.measureText('M').width;
    const ew = charW * 19;
    const eh = params.eyeSize * 7;
    // the text, measured relative to its section (the page may still be scrolling)
    if (textEl) {
      const sb = textEl.closest('section').getBoundingClientRect();
      const r = textEl.getBoundingClientRect();
      textBox = { left: r.left - sb.left, right: r.right - sb.left, top: r.top - sb.top, bottom: r.bottom - sb.top };
    }
    const out = [];
    for (const gap of [22, 22 + eh + 18]) {
      // the ring: a rectangle around the frame, eye centres on it
      const L = mirror.x - 13 - gap - ew / 2;
      const R = mirror.x + mirror.w + 13 + gap + ew / 2;
      const T = mirror.y - 13 - gap * 0.6 - eh / 2;
      const B = mirror.y + mirror.h + 13 + gap * 0.6 + eh / 2;
      const pts = [];
      for (let x = L; x <= R + 1; x += ew + 10) pts.push([x, T], [x, B]);
      for (let y = T + eh + 10; y < B - eh / 2; y += eh + 12) pts.push([L, y], [R, y]);
      for (const [x, y] of pts) {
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
    // the pupil looks toward the middle of the mirror
    const dx = mirror.x + mirror.w / 2 - s.x;
    const dy = mirror.y + mirror.h / 2 - s.y;
    const d = Math.hypot(dx, dy) || 1;
    const e = { x: s.x, y: s.y, alpha: 0, open: 0, px: (dx / d) * 0.42, py: (dy / d) * 0.45, red: Math.random() < 0.3, wobble: Math.random() * 10 };
    eyes.push(e);
    gsap.to(e, { alpha: 1, open: 1, duration: 0.7 * tempo(), ease: 'power2.out' });
    return true;
  }

  function drawEyes() {
    const size = params.eyeSize;
    ctx.font = `600 ${size}px ui-monospace, 'SF Mono', Menlo, monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (const e of eyes) {
      if (e.alpha <= 0.01) continue;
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

  // ---------- your hand ----------
  // You see your hand in the mirror, so that's where it's drawn: the hand points are mapped
  // into the mirror the same way the reflection is. "On the mirror" = your palm close to the
  // camera (it looks big), held there.
  const hand = { seen: false, x: 0, y: 0, size: 0, pts: null, lastSeen: 0 };
  const mouse = { x: -1, y: -1, down: false };
  const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];

  function toMirror(px, py) {
    const fit = coverFit(video.videoWidth, video.videoHeight, mirror.w, mirror.h);
    return [mirror.x + mirror.w - (fit.x + px * fit.s), mirror.y + fit.y + py * fit.s];
  }

  function onHands(results) {
    if (!state.running || state.handInput !== 'hand' || !video.videoHeight) return;
    // if there are two hands, take the one closest to the camera (the biggest)
    let best = null;
    let bestSize = 0;
    for (const r of results ?? []) {
      const k = r.keypoints;
      if (!k || k.length < 21) continue;
      const size = Math.hypot(k[9].x - k[0].x, k[9].y - k[0].y) / video.videoHeight; // wrist → middle knuckle
      if (size > bestSize) {
        best = k;
        bestSize = size;
      }
    }
    if (!best) return;
    const ids = [0, 5, 9, 13, 17]; // the middle of the palm: wrist and the bases of the fingers
    let x = 0;
    let y = 0;
    for (const i of ids) {
      x += best[i].x;
      y += best[i].y;
    }
    const [sx, sy] = toMirror(x / ids.length, y / ids.length);
    const f = hand.seen && performance.now() - hand.lastSeen < 300 ? 0.45 : 1;
    hand.x += (sx - hand.x) * f;
    hand.y += (sy - hand.y) * f;
    hand.size += (bestSize - hand.size) * f;
    hand.pts = best.map((p) => toMirror(p.x, p.y));
    hand.seen = true;
    hand.lastSeen = performance.now();
  }

  const handFresh = () => hand.seen && performance.now() - hand.lastSeen < 300;
  // 0..1: how close your hand is to "on the mirror"
  const closeness = () => (handFresh() ? Math.min(1, hand.size / params.touchSize) : 0);

  function touching() {
    const inside = (x, y) => x > mirror.x && x < mirror.x + mirror.w && y > mirror.y && y < mirror.y + mirror.h;
    if (state.handInput === 'mouse') return mouse.down && inside(mouse.x, mouse.y) ? { x: mouse.x, y: mouse.y } : null;
    if (closeness() < 1) return null;
    const x = Math.min(mirror.x + mirror.w - 4, Math.max(mirror.x + 4, hand.x));
    const y = Math.min(mirror.y + mirror.h - 4, Math.max(mirror.y + 4, hand.y));
    return { x, y };
  }

  // your hand, drawn in the mirror: bones and joints, and a ring on the palm that closes as
  // you come closer (full ring = on the mirror)
  function drawHand() {
    if (state.handInput === 'mouse' || !handFresh()) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(mirror.x, mirror.y, mirror.w, mirror.h);
    ctx.clip();
    const on = closeness() >= 1;
    ctx.strokeStyle = on ? '#ff6a5c' : C.crack;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.globalAlpha = 0.95;
    ctx.beginPath();
    for (const [a, b] of BONES) {
      ctx.moveTo(...hand.pts[a]);
      ctx.lineTo(...hand.pts[b]);
    }
    ctx.stroke();
    for (const [x, y] of hand.pts) {
      ctx.beginPath();
      ctx.arc(x, y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    const r = 22;
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.arc(hand.x, hand.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(hand.x, hand.y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * closeness());
    ctx.stroke();
    ctx.restore();
  }

  function drawCue(text) {
    ctx.font = `13px ui-monospace, 'SF Mono', Menlo, monospace`;
    ctx.fillStyle = C.cue;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.globalAlpha = 0.6 + 0.4 * Math.sin(state.t * 3);
    // under the text, so it never sits on the eyes
    if (textBox) ctx.fillText(`→ ${text}`, textBox.left, textBox.bottom + 28);
    else ctx.fillText(text, mirror.x, mirror.y + mirror.h + 26);
    ctx.globalAlpha = 1;
  }

  // ---------- the loop ----------
  function render(time, deltaMs) {
    const dt = Math.min(0.05, deltaMs / 1000) / tempo();
    state.t += dt;
    const now = performance.now();

    if (state.phase === 'look') {
      // eyes only gather while you look into the mirror
      if (EyesScene.isWatching(now)) {
        state.spawnAcc += dt;
        if (state.spawnAcc >= params.spawnEvery && state.t > 1.2) {
          state.spawnAcc = 0;
          if (spawnEye()) state.lastEyeAt = state.t;
        }
      }
      if (eyes.length >= slots.length && state.t - state.lastEyeAt > params.handAfter) {
        state.phase = 'hand';
        onWantHands();
      }
    } else if (state.phase === 'hand') {
      const touch = touching();
      if (touch) {
        if (state.progress === 0 || !state.contact) {
          state.contact = touch;
          makeCracks(touch.x, touch.y);
        }
        state.progress = Math.min(1, state.progress + dt / params.holdTime);
        if (state.progress >= 1) breakMirror();
      } else {
        state.progress = Math.max(0, state.progress - dt * 0.8);
        if (state.progress === 0) state.contact = null;
      }
    }

    if (state.broken && !state.crumbling && grid && state.t >= state.crumbleAt) crumble();
    if (state.crumbling) updateDust(dt);

    ctx.clearRect(0, 0, W, H);
    drawMirror(state.t);
    drawEyes();
    if (state.phase === 'hand') {
      drawHand();
      drawCue(
        state.handInput === 'mouse'
          ? 'hold the mouse button on the mirror'
          : handFresh() && closeness() < 1
            ? 'closer: put your palm on the mirror'
            : 'place your hand on the mirror'
      );
    }
  }

  function breakMirror() {
    state.phase = 'broken';
    state.broken = true;
    state.crumbleAt = state.t + params.crumbleAfter;
    // the eyes close one by one, starting with the ones nearest to where it broke
    const c = state.contact;
    [...eyes]
      .sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y))
      .forEach((e, i) => {
        gsap.to(e, { open: 0, duration: 0.35 * tempo(), delay: (0.3 + i * 0.12) * tempo(), ease: 'power2.in' });
        gsap.to(e, { alpha: 0, duration: 0.6 * tempo(), delay: (0.65 + i * 0.12) * tempo() });
      });
    onBroken((0.9 + eyes.length * 0.12) * tempo());
  }

  function reset() {
    gsap.killTweensOf(eyes);
    eyes = [];
    cracks = [];
    shards = null;
    dust = [];
    pile = null;
    grid = null;
    Object.assign(state, { phase: 'look', t: 0, spawnAcc: 0, lastEyeAt: 0, progress: 0, contact: null, broken: false, crumbling: false, crumbleAt: 0, glass: 1 });
  }

  return {
    init({ canvas: c, text, video: v, getTempo, wantHands, broken }) {
      canvas = c;
      ctx = canvas.getContext('2d');
      video = v;
      textEl = text;
      tempo = getTempo ?? tempo;
      onWantHands = wantHands ?? onWantHands;
      onBroken = broken ?? onBroken;
      window.addEventListener('pointermove', (e) => {
        mouse.x = e.clientX;
        mouse.y = e.clientY;
      });
      window.addEventListener('pointerdown', () => (mouse.down = true));
      window.addEventListener('pointerup', () => (mouse.down = false));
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
      layout();
      if (state.broken) {
        // coming back to it: it stays broken, the eyes stay closed
        eyes.forEach((e) => Object.assign(e, { alpha: 0 }));
      } else {
        reset();
        layout();
      }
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
