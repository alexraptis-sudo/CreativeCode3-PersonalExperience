// Chapter 05 · The break-through.
// You're inside a net of dots: the walls you set for yourself. Your hands show up in it as
// hand shapes (handPose). Push them toward the camera: the net resists, warms up to red, and
// once you hold it at its limit it tears open all at once. (From experiments/09-break-out.)
//
// Depth = how big your palm looks compared to its size when you first held it still.
// Mouse fallback: the cursor is your hand; hold the mouse button to push in, let go to ease off.

const BreakScene = (() => {
  const params = {
    shape: 'square', // square | circle | char
    cell: 16, // grid spacing in px
    dotMin: 0.12, // dot size where nothing presses (share of a cell)
    dotMax: 0.9, // dot size inside a hand shape
    noise: 0.25,
    noiseSpeed: 0.6,
    fg: '#d9d7d0',
    accent: '#ff2a1f',
    bg: '#000000',
    // hands
    handScale: 1.05, // hand shapes are drawn this much bigger than your real hands
    holdMs: 500, // keep a hand that drops out of tracking for this long
    calibTime: 0.5, // seconds of holding still to measure your resting hand size
    // depth (push toward the camera), as "times your resting hand size"
    contactAt: 1.1, // the hand meets the net
    tearAt: 1.25, // the net is stretched to its limit: red, about to tear
    depthSmooth: 6, // smoothing of the depth signal (higher = faster, jumpier)
    // net resistance (speeds in "×" per second)
    give: 0.08, // how fast the net gives when you push slowly
    speedLimit: 0.35, // push faster than this and the net stiffens and pushes back
    pushback: 0.5, // how hard it pushes back when you push too fast
    relax: 0.12, // how fast it pushes you back out when you stop pushing
    netReach: 2.6, // how far around the hand the net gets pulled (palm widths)
    tremble: 4, // shaking under tension (px)
    // breaking out
    warmFrom: 1.03, // depth where the dots start turning toward the accent colour
    tearTime: 2.2, // seconds in the red (about to tear) before the net tears
    tearDecay: 1, // how fast that builds back down when you ease off (share of build speed)
    requireBoth: false, // both hands have to be in the red
    // model
    modelType: 'lite', // lite = faster, full = more accurate
    cues: true, // small text hints at the bottom
    debug: false,
  };

  const THOUGHTS = 'they hate me · what if · you too · short answer · they want to leave · why did i say that · they are not listening · it was weird · ';
  
  // handPose keypoints: 0 wrist, 1-4 thumb, 5-8 index, 9-12 middle, 13-16 ring, 17-20 pinky
  const FINGERS = [
    [0, 1, 2, 3, 4],
    [5, 6, 7, 8],
    [9, 10, 11, 12],
    [13, 14, 15, 16],
    [17, 18, 19, 20],
  ];
  const PALM_EDGES = [[0, 5], [0, 17], [5, 9], [9, 13], [13, 17]];
  
  // ---------- state ----------
  
  const state = {
    input: 'hand',
    status: 'starting…',
    camera: false,
    loadTime: null,
    torn: 0,
    broken: false,
    snapping: false,
    everTouched: false,
    tear: 0, // 0..1: how close the net is to tearing (builds while you hold it in the red)
  };
  const snap = { shake: 0 };
  const burst = { x: 0, y: 0, r: 0 };
  
  function makeHand(i) {
    return {
      i,
      target: new Float32Array(42), // latest keypoints on screen
      pts: new Float32Array(42), // smoothed keypoints on screen
      disp: new Float32Array(42), // what is drawn (scaled hand shape)
      has: false,
      lastSeen: -1e9,
      seen: false,
      active: 0,
      vcx: 0, vcy: 0, // palm centre in video px (to match detections to hands)
      size: 0, // palm size in video px (or mouse units)
      boxH: 0, // share of the video height the hand covers
      cx: 0, cy: 0, palmW: 40, // palm centre + width on screen
      base: 0, // resting palm size (0 = not measured yet)
      calibT: 0, calibSum: 0, calibN: 0,
      d: 1, dPrev: 1, dv: 0, // depth ratio, and how fast it changes (×/s)
      n: 1, // how far the NET has been pushed (lags behind d: resistance)
      contact: false,
      tension: 0, gap: 0,
      tooFast: false, red: false,
      phase: 'not visible',
      segs: [], // hand shape segments for drawing
    };
  }
  const hands = [makeHand(0), makeHand(1)];

  let canvas;
  let ctx;
  let cueEl;
  let onBroken = null;
  let tempo = () => 1;
  let toScreen = () => [0, 0];
  state.input = 'hand';

  // ---------- canvas + grid ----------
  
  let W = 0;
  let H = 0;
  let G = null;
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    buildGrid();
  }
  
  function buildGrid() {
    const s = params.cell;
    const cols = Math.ceil(W / s) + 1;
    const rows = Math.ceil(H / s) + 1;
    const n = cols * rows;
    G = {
      n, cols, rows,
      hx: new Float32Array(n), hy: new Float32Array(n),
      ox: new Float32Array(n), oy: new Float32Array(n),
      torn: new Uint8Array(n),
      fx: new Float32Array(n), fy: new Float32Array(n),
      vx: new Float32Array(n), vy: new Float32Array(n),
      life: new Float32Array(n),
      char: new Array(n),
    };
    for (let i = 0; i < n; i++) {
      G.hx[i] = (i % cols) * s;
      G.hy[i] = Math.floor(i / cols) * s;
      G.life[i] = 1;
      G.char[i] = THOUGHTS[i % THOUGHTS.length];
    }
  }

  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  
  function onHands(results) {
    const now = performance.now();
    const found = results.filter((r) => r.keypoints?.length === 21 && (r.confidence ?? 1) > 0.5);
    const taken = [false, false];
    for (const r of found) {
      const k = r.keypoints;
      const vcx = (k[0].x + k[5].x + k[9].x + k[17].x) / 4;
      const vcy = (k[0].y + k[5].y + k[9].y + k[17].y) / 4;
      // match to the hand slot it was closest to last time (free slots come last)
      let best = -1;
      let bestD = Infinity;
      hands.forEach((h, i) => {
        if (taken[i]) return;
        const recent = now - h.lastSeen < 1000;
        const dd = recent ? dist(vcx, vcy, h.vcx, h.vcy) : 1e5 + i;
        if (dd < bestD) {
          bestD = dd;
          best = i;
        }
      });
      if (best < 0) continue;
      taken[best] = true;
      const h = hands[best];
      let minY = Infinity;
      let maxY = -Infinity;
      k.forEach((p, j) => {
        const [x, y] = toScreen(p.x, p.y);
        h.target[j * 2] = x;
        h.target[j * 2 + 1] = y;
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      });
      if (!h.has || now - h.lastSeen > 1000) h.pts.set(h.target);
      h.has = true;
      h.vcx = vcx;
      h.vcy = vcy;
      // palm size: knuckle to knuckle (index → pinky) and wrist → middle knuckle.
      // Taking the bigger one keeps it working when the hand tilts a bit.
      h.size = Math.max(dist(k[5].x, k[5].y, k[17].x, k[17].y) * 1.1, dist(k[0].x, k[0].y, k[9].x, k[9].y));
      h.boxH = (maxY - minY) / (video.videoHeight || 480);
      h.lastSeen = now;
    }
  }

  // ---------- mouse: the cursor is your hand, hold the button to push in ----------
  // an open hand, palm towards you, in palm widths around the palm centre
  const TEMPLATE = [
    [0.02, 0.83], [-0.43, 0.53], [-0.73, 0.23], [-0.93, -0.07], [-1.08, -0.32],
    [-0.38, -0.27], [-0.43, -0.82], [-0.46, -1.12], [-0.48, -1.37],
    [-0.08, -0.37], [-0.1, -0.97], [-0.11, -1.29], [-0.12, -1.57],
    [0.2, -0.32], [0.24, -0.87], [0.26, -1.17], [0.28, -1.42],
    [0.44, -0.19], [0.52, -0.62], [0.57, -0.87], [0.6, -1.07],
  ];
  const mouse = { x: 0, y: 0, inside: false, depth: 1, down: false };
  window.addEventListener('pointermove', (e) => {
    const r = canvas?.getBoundingClientRect();
    mouse.x = e.clientX - (r?.left ?? 0);
    mouse.y = e.clientY - (r?.top ?? 0);
    mouse.inside = true;
  });
  document.addEventListener('pointerleave', () => (mouse.inside = false));
  window.addEventListener('pointerdown', () => (mouse.down = true));
  window.addEventListener('pointerup', () => (mouse.down = false));

  function updateMouseHand(dt, now) {
    const h = hands[0];
    hands[1].lastSeen = -1e9;
    // holding the button pushes in slowly (like leaning in); letting go eases back out
    mouse.depth = Math.min(1.6, Math.max(1, mouse.depth + (mouse.down ? 0.22 : -0.5) * dt));
    if (!mouse.inside) return;
    const unit = Math.min(W, H) * 0.06 * mouse.depth; // palm width on screen
    TEMPLATE.forEach(([x, y], j) => {
      h.target[j * 2] = mouse.x + x * unit;
      h.target[j * 2 + 1] = mouse.y + y * unit;
    });
    if (!h.has) h.pts.set(h.target);
    h.has = true;
    h.size = 100 * mouse.depth;
    h.boxH = 0;
    h.lastSeen = now;
  }

  function resetHand(h) {
    Object.assign(h, {
      has: false, lastSeen: -1e9, seen: false, base: 0, calibT: 0, calibSum: 0, calibN: 0,
      d: 1, dPrev: 1, dv: 0, n: 1, contact: false, tension: 0, gap: 0,
      tooFast: false, red: false, phase: 'not visible',
    });
  }

  // ---------- the net: depth, resistance, tearing ----------
  
  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  
  function updateHands(dt, now) {
    if (state.input === 'mouse') updateMouseHand(dt, now);
  
    for (const h of hands) {
      h.seen = h.has && now - h.lastSeen < params.holdMs;
      h.active += ((h.seen ? 1 : 0) - h.active) * Math.min(1, dt * 6);
      h.red = false;
  
      if (!h.seen) {
        // gone: the net lets go. After 2 s the resting size has to be measured again.
        h.contact = false;
        h.n = h.d = h.dPrev = 1;
        h.dv = 0;
        h.tension = Math.max(0, h.tension - dt * 3);
        h.phase = 'not visible';
        if (now - h.lastSeen > 2000) h.base = 0;
        continue;
      }
  
      // smooth the points, find palm centre + width on screen
      const k = Math.min(1, dt * 18);
      for (let j = 0; j < 42; j++) h.pts[j] += (h.target[j] - h.pts[j]) * k;
      const P = h.pts;
      h.cx = (P[0] + P[10] + P[18] + P[34]) / 4;
      h.cy = (P[1] + P[11] + P[19] + P[35]) / 4;
      h.palmW += (Math.max(10, dist(P[10], P[11], P[34], P[35])) - h.palmW) * k;
  
      // 1. measure the resting size: hold still for calibTime
      if (!h.base) {
        if (state.input === 'mouse') {
          h.base = 100;
        } else {
          const mean = h.calibN ? h.calibSum / h.calibN : h.size;
          if (Math.abs(h.size - mean) / mean > 0.12) {
            h.calibT = h.calibSum = h.calibN = 0; // moved: start again
          }
          h.calibT += dt;
          h.calibSum += h.size;
          h.calibN++;
          h.phase = 'hold still';
          if (h.calibT >= params.calibTime) {
            h.base = h.calibSum / h.calibN;
            h.d = h.dPrev = h.n = 1;
          }
        }
        buildShape(h, 1);
        continue;
      }
  
      // 2. depth: how much bigger the palm looks than at rest, and how fast that changes
      h.d += (h.size / h.base - h.d) * Math.min(1, dt * params.depthSmooth);
      const v = (h.d - h.dPrev) / Math.max(dt, 1e-3);
      h.dPrev = h.d;
      h.dv += (v - h.dv) * Math.min(1, dt * 6);
      const pushing = h.dv > 0.02 || (state.input === 'mouse' && mouse.down); // mouse: holding the button = pushing
  
      // hand fills most of the frame: tracking gets unreliable, so the net just holds still
      if (h.boxH > 0.85) {
        h.red = h.contact && h.n >= params.tearAt;
        buildShape(h, h.contact ? h.n / h.d : 1);
        continue;
      }
  
      if (h.d < params.contactAt && h.n <= params.contactAt + 0.001) {
        // approaching: no net yet
        h.contact = false;
        h.n = h.d;
        h.tooFast = false;
        h.tension = Math.max(0, h.tension - dt * 3);
        h.gap = 0;
        h.phase = 'approach';
      } else {
        // 3. the net: it only gives slowly, and pushes back
        h.contact = true;
        state.everTouched = true;
        const progress = clamp01((h.n - params.contactAt) / (params.tearAt - params.contactAt));
        const netMax = params.tearAt + 0.08; // the net never stretches further than this
        h.tooFast = h.dv > params.speedLimit;
        if (h.d <= h.n) {
          h.n = h.d; // pulling back: the net follows you back
        } else if (h.tooFast) {
          h.n = Math.max(params.contactAt, h.n - params.pushback * dt); // stiffens + pushes back
        } else if (pushing) {
          h.n += Math.min(h.d - h.n, params.give * (1 - 0.7 * progress) * dt); // gives, slower the deeper
        } else {
          h.n = Math.max(params.contactAt, h.n - params.relax * dt); // stopped: it pushes you back out
        }
        if (h.d < params.contactAt) h.n = Math.min(h.n, h.d);
        h.n = Math.min(h.n, netMax);
        h.tension = clamp01((h.n - params.contactAt) / (params.tearAt - params.contactAt));
        h.gap = clamp01((h.d - h.n) / 0.2);
        h.red = !state.broken && h.n >= params.tearAt;
        h.phase = h.tooFast ? 'too fast' : h.red ? 'about to tear' : h.tension > 0.05 ? 'resisting' : 'touching';
      }
  
      // the net holds the hand back: draw it smaller by n / d
      buildShape(h, h.contact ? h.n / h.d : 1);
    }
  
    // 4. holding the net in the red builds up to the tear; easing off builds it back down
    const seenHands = hands.filter((h) => h.seen && h.base);
    const inRed = params.requireBoth
      ? seenHands.length === 2 && seenHands.every((h) => h.red)
      : seenHands.some((h) => h.red);
    if (!state.broken && !state.snapping) {
      if (inRed) state.tear = Math.min(1, state.tear + dt / params.tearTime);
      else state.tear = Math.max(0, state.tear - (dt / params.tearTime) * params.tearDecay);
    }
  }
  
  // segments of the hand shape that dots are measured against
  function buildShape(h, depthScale) {
    const sc = params.handScale * depthScale;
    const P = h.pts;
    const D = h.disp;
    for (let j = 0; j < 21; j++) {
      D[j * 2] = h.cx + (P[j * 2] - h.cx) * sc;
      D[j * 2 + 1] = h.cy + (P[j * 2 + 1] - h.cy) * sc;
    }
    h.dispW = h.palmW * sc;
    const segs = [];
    for (const f of FINGERS) for (let j = 0; j < f.length - 1; j++) segs.push(f[j], f[j + 1]);
    for (const [a, b] of PALM_EDGES) segs.push(a, b);
    h.segs = segs;
    // the wrist: handPose stops at the wrist point, so extend it a bit past it,
    // away from the middle knuckle, to make the shape read as a hand on an arm
    const wx = D[0];
    const wy = D[1];
    const ux = wx - D[18];
    const uy = wy - D[19];
    const ul = Math.hypot(ux, uy) || 1;
    h.wrist = [wx, wy, wx + (ux / ul) * h.dispW * 0.9, wy + (uy / ul) * h.dispW * 0.9];
  }
  
  function distToSeg(x, y, ax, ay, bx, by) {
    const vx = bx - ax;
    const vy = by - ay;
    const len2 = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / len2));
    return dist(x, y, ax + vx * t, ay + vy * t);
  }
  
  // distance from a point to the hand shape (negative = inside)
  function handDistance(h, x, y) {
    const D = h.disp;
    const rf = h.dispW * 0.12; // finger thickness
    let best = dist(x, y, h.cx, h.cy) - h.dispW * 0.5; // the palm
    const s = h.segs;
    for (let j = 0; j < s.length; j += 2) {
      const ax = D[s[j] * 2];
      const ay = D[s[j] * 2 + 1];
      const bx = D[s[j + 1] * 2];
      const by = D[s[j + 1] * 2 + 1];
      const vx = bx - ax;
      const vy = by - ay;
      const len2 = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / len2));
      const dd = dist(x, y, ax + vx * t, ay + vy * t) - rf;
      if (dd < best) best = dd;
    }
    // palm → wrist → a bit of forearm, thicker than a finger
    if (h.wrist) {
      const [ax, ay, bx, by] = h.wrist;
      const vx = bx - ax;
      const vy = by - ay;
      const len2 = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / len2));
      const dd = dist(x, y, ax + vx * t, ay + vy * t) - h.dispW * 0.34;
      if (dd < best) best = dd;
      const dp = distToSeg(x, y, h.cx, h.cy, ax, ay) - h.dispW * 0.4;
      if (dp < best) best = dp;
    }
    return best;
  }
  
  function tryBreakOut() {
    if (state.broken || state.snapping) return;
    if (state.tear < 1) return;
    state.snapping = true;
    // the net tears open from between the hands that were holding it in the red
    const red = hands.filter((h) => h.seen && h.red);
    const from = red.length ? red : hands.filter((h) => h.seen);
    burst.x = from.length ? from.reduce((a, h) => a + h.cx, 0) / from.length : W / 2;
    burst.y = from.length ? from.reduce((a, h) => a + h.cy, 0) / from.length : H / 2;
    burst.r = 0;
    // the snap: one last moment of full tension, then it lets go
    gsap.timeline()
      .to(snap, { shake: 1, duration: 0.4, ease: 'power2.in' })
      .add(() => {
        state.broken = true;
        snap.shake = 0;
      })
      .to(burst, { r: Math.hypot(W, H) * 1.1, duration: 0.8, ease: 'expo.out' })
      .add(() => onBroken?.(), '+=0.2');
    console.log('[break-through] broke out');
  }

  function reset() {
    gsap.killTweensOf([burst, snap]);
    burst.r = 0;
    snap.shake = 0;
    state.broken = false;
    state.snapping = false;
    state.tear = 0;
    state.everTouched = false;
    hands.forEach(resetHand);
    mouse.depth = 1;
    buildGrid();
  }

  // ---------- field: update + draw ----------
  
  // blend two #rrggbb colours
  function mixHex(a, b, t) {
    const pa = parseInt(a.slice(1), 16);
    const pb = parseInt(b.slice(1), 16);
    const ch = (p, sh) => (p >> sh) & 255;
    const m = (sh) => Math.round(ch(pa, sh) + (ch(pb, sh) - ch(pa, sh)) * t);
    return `rgb(${m(16)}, ${m(8)}, ${m(0)})`;
  }
  
  const smoothstep = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  
  function inTear(x, y) {
    return state.broken && dist(x, y, burst.x, burst.y) < burst.r;
  }
  
  function render(time, deltaMs) {
    const dt = Math.min(0.05, deltaMs / 1000) / tempo();
    const now = performance.now();
    const t = time;
    updateHands(dt, now);
  
    const s = params.cell;
    const live = hands.filter((h) => h.active > 0.02 && h.segs.length);
    // per hand: bounding box (for speed), net reach, how present the hand is
    for (const h of live) {
      h.netR = h.dispW * params.netReach;
      const m = Math.max(h.netR, h.dispW * 2.4);
      h.box = [h.cx - m, h.cy - m, h.cx + m, h.cy + m];
      // calibrating: faint; approaching: brighter the closer; on the net: full
      h.presence = !h.base ? 0.35 : h.contact ? 1 : 0.45 + 0.55 * clamp01((h.d - 1) / (params.contactAt - 1));
      // colour: warms smoothly with how far the net is pushed (palm size), the last bit
      // comes from holding it at its limit (the tear building up)
      const push = h.base ? clamp01((h.n - params.warmFrom) / Math.max(0.01, params.tearAt - params.warmFrom)) : 0;
      h.heat = (push * push * (3 - 2 * push)) * 0.8 + (h.red ? state.tear * 0.2 : 0);
    }
    // colour levels from the dot colour to the accent
    const LEVELS = 16;
    const palette = [];
    for (let l = 0; l <= LEVELS; l++) palette.push(mixHex(params.fg, params.accent, l / LEVELS));
    const dimL = palette.map(() => new Path2D());
    const mainL = palette.map(() => new Path2D());
    const charsL = palette.map(() => []);
    const charsDimL = palette.map(() => []);
  
    const flying = new Path2D();
    let tornCount = 0;
    const shakeAll = snap.shake * 8;
  
    for (let i = 0; i < G.n; i++) {
      const hx = G.hx[i];
      const hy = G.hy[i];
      const torn = inTear(hx, hy);
      if (torn) tornCount++;
  
      if (torn && !G.torn[i]) {
        G.torn[i] = 1;
        const src = burst;
        const a = Math.atan2(hy - src.y, hx - src.x) + (Math.random() - 0.5) * 0.8;
        const sp = (state.broken ? 500 : 250) + Math.random() * 450;
        G.vx[i] = Math.cos(a) * sp;
        G.vy[i] = Math.sin(a) * sp;
        G.fx[i] = G.ox[i];
        G.fy[i] = G.oy[i];
      }
      if (G.torn[i]) {
        // your hand still shows through the hole
        let through = 0;
        for (const h of live) {
          const b = h.box;
          if (hx < b[0] || hx > b[2] || hy < b[1] || hy > b[3]) continue;
          through = Math.max(through, smoothstep(1 - Math.max(0, handDistance(h, hx, hy)) / (s * 0.8)) * h.active);
        }
        if (through > 0.05) {
          const size = s * (params.dotMin + (params.dotMax - params.dotMin) * through);
          mainL[0].rect(hx - size / 2, hy - size / 2, size, size);
        }
        G.fx[i] += G.vx[i] * dt;
        G.fy[i] += G.vy[i] * dt;
        G.vx[i] *= 0.985;
        G.vy[i] *= 0.985;
        G.life[i] = Math.max(0, G.life[i] - dt * 1.4);
        if (G.life[i] > 0) {
          const size = s * 0.45 * G.life[i];
          flying.rect(hx + G.fx[i] - size / 2, hy + G.fy[i] - size / 2, size, size);
        } else if (!torn) {
          G.torn[i] = 0;
          G.ox[i] = G.oy[i] = 0;
        }
        continue;
      }
      if (G.life[i] < 1) G.life[i] = Math.min(1, G.life[i] + dt * 1.5);
  
      let press = 0;
      let tx = 0;
      let ty = 0;
      let stress = 0;
      let bump = 0;
      let heat = 0;
      for (const h of live) {
        const b = h.box;
        if (hx < b[0] || hx > b[2] || hy < b[1] || hy > b[3]) continue;
        // inside the hand shape: dots grow (that's how your hand shows up)
        const hd = handDistance(h, hx, hy);
        const inHand = smoothstep(1 - Math.max(0, hd) / (s * 0.8)) * h.active;
        press = Math.max(press, inHand * h.presence);
        heat = Math.max(heat, inHand * h.heat);
        if (!h.contact) continue;
        // around it: the net is stretched outward and bulges toward you
        const dx = hx - h.cx;
        const dy = hy - h.cy;
        const dc = Math.hypot(dx, dy) || 1;
        const fall = smoothstep(1 - dc / h.netR) * h.active;
        if (fall <= 0) continue;
        // only the net outside the hand is pushed aside (bunching up at its edge)
        if (hd > 0) {
          const edge = smoothstep(1 - hd / (h.dispW * 1.5));
          const pull = edge * h.tension * h.dispW * 0.2 * h.active;
          tx += (dx / dc) * pull;
          ty += (dy / dc) * pull;
        }
        bump = Math.max(bump, fall * h.tension * 0.35);
        stress = Math.max(stress, fall * Math.min(1, Math.max(h.tension * 0.6, h.gap * 0.6, h.tooFast ? 1 : 0)));
        // in the red: the red spreads out from the hand as the tear builds up
        // the warmth spreads further out the harder the net is pushed
        const spread = smoothstep(1 - dc / (h.netR * (0.5 + 0.5 * h.heat)));
        heat = Math.max(heat, spread * h.heat * h.active);
        if (h.red) stress = Math.max(stress, fall * (0.6 + 0.4 * state.tear));
      }
      const shake = (stress > 0.3 ? params.tremble * (stress - 0.3) / 0.7 : 0) * (live.some((h) => h.tooFast) ? 2 : 1) + shakeAll;
      if (shake) {
        tx += (Math.random() - 0.5) * 2 * shake;
        ty += (Math.random() - 0.5) * 2 * shake;
      }
      G.ox[i] += (tx - G.ox[i]) * Math.min(1, dt * 12);
      G.oy[i] += (ty - G.oy[i]) * Math.min(1, dt * 12);
  
      const n = params.noise
        ? (Math.sin(hx * 0.031 + t * params.noiseSpeed) * Math.cos(hy * 0.027 - t * params.noiseSpeed * 1.3) +
            Math.sin((hx + hy) * 0.013 + t * params.noiseSpeed * 0.7)) * 0.5 * params.noise
        : 0;
  
      const amount = Math.max(0, Math.min(1, press + bump + stress * 0.25 + n * 0.35));
      const size = s * (params.dotMin + (params.dotMax - params.dotMin) * amount) * G.life[i];
      if (size < 0.4) continue;
      const x = hx + G.ox[i];
      const y = hy + G.oy[i];
      // eased so the first half of the push stays subtle and the red really comes at the end
      const level = Math.round(Math.pow(Math.max(heat, snap.shake), 1.6) * LEVELS);
      const bright = amount > 0.18 || level > 0;
  
      if (params.shape === 'char') {
        (bright ? charsL : charsDimL)[level].push(i, x, y, size);
      } else {
        const path = (bright ? mainL : dimL)[level];
        if (params.shape === 'circle') {
          path.moveTo(x + size / 2, y);
          path.arc(x, y, size / 2, 0, Math.PI * 2);
        } else {
          path.rect(x - size / 2, y - size / 2, size, size);
        }
      }
    }
    state.torn = tornCount / G.n;
    tryBreakOut();
  
    ctx.fillStyle = params.bg;
    ctx.fillRect(0, 0, W, H);
    if (params.shape === 'char') {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const drawChars = (list, color, alpha) => {
        ctx.fillStyle = color;
        ctx.globalAlpha = alpha;
        for (let j = 0; j < list.length; j += 4) {
          const fs = Math.max(6, list[j + 3] * 1.15);
          ctx.font = `600 ${fs.toFixed(0)}px ui-monospace, Menlo, monospace`;
          ctx.fillText(G.char[list[j]], list[j + 1], list[j + 2]);
        }
        ctx.globalAlpha = 1;
      };
      palette.forEach((c, l) => {
        drawChars(charsDimL[l], c, 0.35);
        drawChars(charsL[l], c, 1);
      });
    } else {
      palette.forEach((c, l) => {
        ctx.fillStyle = c;
        ctx.globalAlpha = 0.45;
        ctx.fill(dimL[l]);
        ctx.globalAlpha = 1;
        ctx.fill(mainL[l]);
      });
    }
    ctx.fillStyle = params.accent;
    ctx.globalAlpha = 0.8;
    ctx.fill(flying);
    ctx.globalAlpha = 1;
  
    // measuring the resting size: a ring that fills up around the palm
    for (const h of hands) {
      if (!h.seen || h.base || state.input === 'mouse') continue;
      ctx.strokeStyle = params.fg;
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(h.cx, h.cy, h.dispW * 1.6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, h.calibT / params.calibTime));
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  
    updateCue();
  }

  // small text hint under the net
  let cueText = '';
  function updateCue() {
    let text = '';
    if (!state.broken && !state.snapping) {
      const seen = hands.filter((h) => h.seen);
      if (state.input === 'hand' && !seen.length) text = 'raise your hands, palms to the screen';
      else if (seen.some((h) => !h.base)) text = 'hold still';
      else if (seen.some((h) => h.tooFast)) text = 'slower';
      else if (!state.everTouched || !seen.some((h) => h.contact)) text = state.input === 'mouse' ? 'hold the mouse button to push through' : 'push slowly toward the screen';
    }
    if (text !== cueText) {
      cueText = text;
      cueEl.textContent = text;
      cueEl.style.opacity = text ? 1 : 0;
    }
  }

  let running = false;
  return {
    init({ canvas: c, cue, video, getTempo, onBreak }) {
      canvas = c;
      ctx = canvas.getContext('2d');
      cueEl = cue;
      tempo = getTempo ?? tempo;
      onBroken = onBreak;
      toScreen = makeMapper(video, () => ({ W, H }));
      resize();
      window.addEventListener('resize', resize);
    },
    onHands,
    setInput(kind) {
      state.input = kind;
      hands.forEach(resetHand);
      mouse.depth = 1;
    },
    start() {
      if (running) return;
      running = true;
      resize();
      gsap.ticker.add(render);
    },
    stop() {
      running = false;
      gsap.ticker.remove(render);
    },
    reset,
    get broken() {
      return state.broken;
    },
  };
})();
