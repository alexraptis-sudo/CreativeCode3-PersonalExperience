// ASCII fog for the intro screens.
// Clouds of characters creep in from the four corners and leave the middle clear
// for the text. Move the mouse through it to push it around; hold the button to
// push harder. It drifts back slowly on its own. fog.clear() blows it away.
//
// How it works:
//   density(x, y) = soft union of a few circles per corner ("blobs"), with their
//   edges wobbled by moving noise, minus an oval in the middle.
//   The mouse doesn't move the fog itself: every cell has an offset that the
//   mouse drags along, and the cell shows the density from where it was dragged
//   from. Offsets spring back, so the fog flows back.
//   Characters are drawn from a pre-rendered sheet (one drawImage per cell).

function createFog(canvas, options = {}) {
  const o = {
    cellW: 10, // px per character, horizontally
    cellH: 15, // and vertically
    ramp: ' .·:;~=+*%#', // thin → dense
    color: '236, 235, 230', // r, g, b of the characters
    speed: 0.05, // how fast the fog drifts
    wobble: 0.22, // how much noise eats into the cloud edges
    pushRadius: 170, // px around the cursor that gets pushed
    pushStrength: 1.3,
    returnSpeed: 0.7, // how fast pushed fog flows back (per second)
    clearOval: [0.27, 0.22], // half-size of the clear middle (share of width, height): smaller = fog creeps further in
    ...options,
  };
  const ctx = canvas.getContext('2d');

  // corner clouds: [x, y, radius]. x as share of the width, y and radius as share of the height.
  // They melt together (metaballs), so a few overlapping circles make one billowy cloud.
  const BLOBS = [
    // top left
    [0.0, 0.0, 0.391], [0.18, 0.02, 0.23], [0.3, 0.0, 0.149], [0.03, 0.24, 0.172], [0.11, 0.3, 0.092],
    // top right
    [1.0, 0.0, 0.368], [0.85, 0.02, 0.161], [0.82, 0.17, 0.127], [0.95, 0.27, 0.138],
    // bottom left
    [0.0, 1.0, 0.414], [0.17, 0.9, 0.218], [0.31, 0.97, 0.172], [0.01, 0.76, 0.149], [0.38, 1.0, 0.115],
    // bottom right
    [1.0, 1.0, 0.391], [0.87, 0.8, 0.184], [0.76, 0.97, 0.172], [0.97, 0.68, 0.127],
  ];

  let W = 0;
  let H = 0;
  let cols = 0;
  let rows = 0;
  let offX = null; // per-cell drag offsets (px)
  let offY = null;
  let atlas = null;
  const LEVELS = o.ramp.length;
  const ALPHAS = 6; // brightness steps per character
  const state = { amount: 0, running: false, blowX: 0, blowY: 0, blow: 0 };

  function buildAtlas(dpr) {
    atlas = document.createElement('canvas');
    atlas.width = o.cellW * LEVELS * dpr;
    atlas.height = o.cellH * ALPHAS * dpr;
    const a = atlas.getContext('2d');
    a.scale(dpr, dpr);
    a.font = `${Math.round(o.cellH * 0.8)}px ui-monospace, 'SF Mono', Menlo, monospace`;
    a.textAlign = 'center';
    a.textBaseline = 'middle';
    for (let al = 0; al < ALPHAS; al++) {
      a.fillStyle = `rgba(${o.color}, ${0.18 + (0.82 * (al + 1)) / ALPHAS})`;
      for (let l = 1; l < LEVELS; l++) a.fillText(o.ramp[l], l * o.cellW + o.cellW / 2, al * o.cellH + o.cellH / 2);
    }
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cols = Math.ceil(W / o.cellW);
    rows = Math.ceil(H / o.cellH);
    offX = new Float32Array(cols * rows);
    offY = new Float32Array(cols * rows);
    buildAtlas(dpr);
  }

  // small, fast value noise (smooth random hills), good enough for fog
  function hash(x, y) {
    let h = (x * 374761393 + y * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }
  function noise(x, y) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi);
    const b = hash(xi + 1, yi);
    const c = hash(xi, yi + 1);
    const d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  const fbm = (x, y) => noise(x, y) * 0.6 + noise(x * 2.1 + 7, y * 2.1 + 3) * 0.3 + noise(x * 4.3 + 1, y * 4.3 + 9) * 0.1;

  const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

  // how much fog there is at a point (0..1)
  function density(x, y, t) {
    // big slow noise bends the cloud edges, small noise gives the inside some grain
    const n = fbm(x * 0.0035 + t * o.speed, y * 0.0035 - t * o.speed * 0.6);
    let field = 0;
    for (let i = 0; i < BLOBS.length; i++) {
      const b = BLOBS[i];
      const r = b[2] * H * (1 + 0.06 * Math.sin(t * 0.35 + i * 1.7)); // slow breathing
      const dx = x - b[0] * W;
      const dy = y - b[1] * H;
      field += Math.exp(-((dx * dx + dy * dy) / (r * r)) * 1.6);
    }
    let d = smooth((field + (n - 0.5) * o.wobble * 3 - 0.4) / 0.85);
    // keep the middle clear for the text
    const ex = (x / W - 0.5) / o.clearOval[0];
    const ey = (y / H - 0.5) / o.clearOval[1];
    d *= smooth((Math.hypot(ex, ey) - 0.85) * 1.5);
    const grain = noise(x * 0.03 + t * 0.6, y * 0.05 - t * 0.4);
    return d * d * (0.55 + 0.45 * grain); // squared: thin edges, denser only deep inside
  }

  // ---------- mouse ----------
  const mouse = { x: -1e4, y: -1e4, px: -1e4, py: -1e4, down: false, moved: false };
  window.addEventListener('pointermove', (e) => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.moved = true;
  });
  window.addEventListener('pointerdown', () => (mouse.down = true));
  window.addEventListener('pointerup', () => (mouse.down = false));
  document.addEventListener('pointerleave', () => {
    mouse.x = mouse.y = mouse.px = mouse.py = -1e4;
  });

  function push(dt) {
    // spring every offset back
    const back = Math.exp(-o.returnSpeed * dt);
    for (let i = 0; i < offX.length; i++) {
      offX[i] *= back;
      offY[i] *= back;
    }
    if (mouse.px < -1e3) {
      mouse.px = mouse.x;
      mouse.py = mouse.y;
      return;
    }
    const vx = mouse.x - mouse.px;
    const vy = mouse.y - mouse.py;
    mouse.px = mouse.x;
    mouse.py = mouse.y;
    const R = o.pushRadius * (mouse.down ? 1.6 : 1);
    const k = o.pushStrength * (mouse.down ? 1.8 : 1);
    const c0 = Math.max(0, Math.floor((mouse.x - R) / o.cellW));
    const c1 = Math.min(cols - 1, Math.ceil((mouse.x + R) / o.cellW));
    const r0 = Math.max(0, Math.floor((mouse.y - R) / o.cellH));
    const r1 = Math.min(rows - 1, Math.ceil((mouse.y + R) / o.cellH));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const cx = c * o.cellW - mouse.x;
        const cy = r * o.cellH - mouse.y;
        const d = Math.hypot(cx, cy);
        if (d > R) continue;
        const f = smooth(1 - d / R);
        const i = r * cols + c;
        // dragged along with the cursor...
        offX[i] += vx * f * k;
        offY[i] += vy * f * k;
        // ...and pushed away from it, so the cursor clears a little pocket
        if (d > 1) {
          const out = f * f * (mouse.down ? 9 : 3) * dt * 60;
          offX[i] += (cx / d) * out * 0.15;
          offY[i] += (cy / d) * out * 0.15;
        }
        // keep it from getting silly
        offX[i] = Math.max(-400, Math.min(400, offX[i]));
        offY[i] = Math.max(-400, Math.min(400, offY[i]));
      }
    }
  }

  // ---------- draw ----------
  let last = performance.now();
  function frame(now) {
    if (!state.running) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = now / 1000;
    push(dt);
    ctx.clearRect(0, 0, W, H);
    if (state.amount > 0.001) {
      const diag = Math.hypot(W, H) * 0.5;
      const dpr = canvas.width / W;
      const sw = o.cellW * dpr;
      const sh = o.cellH * dpr;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const i = r * cols + c;
          const x = c * o.cellW;
          const y = r * o.cellH;
          // the density shown here comes from where this cell was dragged from
          let d = density(x - offX[i], y - offY[i], t) * state.amount;
          // clearing the fog: it blows outward from the middle
          if (state.blow > 0) d *= 1 - smooth((state.blow * 1.4 - Math.hypot(x - state.blowX, y - state.blowY) / diag) * 2);
          if (d < 0.06) continue;
          const level = Math.min(LEVELS - 1, 1 + Math.floor(d * (LEVELS - 1)));
          const al = Math.min(ALPHAS - 1, Math.floor(d * ALPHAS));
          ctx.drawImage(atlas, level * sw, al * sh, sw, sh, x, y, o.cellW, o.cellH);
        }
      }
    }
    requestAnimationFrame(frame);
  }

  window.addEventListener('resize', resize);
  resize();

  return {
    start() {
      if (state.running) return;
      state.running = true;
      canvas.style.display = 'block';
      last = performance.now();
      requestAnimationFrame(frame);
      gsap.to(state, { amount: 1, duration: 2.5, ease: 'sine.out' });
    },
    // blow the fog away (when the story starts), then stop drawing
    clear({ duration = 5 } = {}) {
      state.blowX = W / 2;
      state.blowY = H / 2;
      // the clear middle slowly widens while the fog thins out, so it drifts off instead of vanishing
      gsap.to(state, { blow: 1, duration, ease: 'sine.inOut' });
      return gsap.to(state, {
        amount: 0,
        duration: duration * 1.1,
        ease: 'power1.in',
        onComplete: () => {
          state.running = false;
          canvas.style.display = 'none';
        },
      });
    },
    state,
    options: o,
  };
}
