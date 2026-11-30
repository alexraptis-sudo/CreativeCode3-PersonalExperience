// The story as a row of scenes: every chapter is one thing you DO, with a line or two around it.
// Text and scene data come from content.js. Scenes (by `scene` in content.js):
//
//   typing    02  type a first line; your head critiques it and deletes it, until you give up   [GSAP + ScrambleText]
//   wordfield 03  pinned: words blink in around the conversation, coloured blocks flicker behind them
//                 (text switches dark/light to stay readable), then each block turns the colour of its word
//                 and swallows it, until only the conversation is left                                                             [ScrollTrigger pin + scrub]
//   thoughts  03  (alternative) push crowding thoughts away with the cursor, they creep back      [ticker physics]
//   replies   04  hover a reply to hear what your head makes of it; "what if"s pile up             [ScrambleText]
//   clock     05  drag the clock through the night; a thought at every step, the page darkens     [drag + ScrambleText]
//   breakout  06  hold to push into a net of dots until it tears; the lines you missed appear      [canvas, demo 09]
//   breathe   07  hold to breathe in, let go to breathe out; each breath reveals a third of the
//                 message, then click each assumption to see what was really going on             [DrawSVG + ScrambleText]
//   lean      08  move right (or lean in) and the rough figure softens                            [MorphSVG]
//
// Nothing is gated: you can scroll past every scene. Lines in `after` appear once a scene is done.

gsap.registerPlugin(ScrollTrigger, SplitText, ScrambleTextPlugin, DrawSVGPlugin, MorphSVGPlugin);

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

// ===================== page =====================

function renderContent(container) {
  container.innerHTML = '';
  SECTIONS.forEach((sec, i) => {
    const el = document.createElement('section');
    el.className = `chapter scene-${sec.scene}`;
    el.id = `chapter-${sec.id}`;
    el.dataset.id = sec.id;
    const num = String(i + 1).padStart(2, '0');
    const hint = sec.hint ? `<p class="hint" data-hint-mouse="${esc(sec.hint.mouse)}" data-hint-camera="${esc(sec.hint.camera)}">${esc(sec.hint.mouse)}</p>` : '';
    const after = (sec.after ?? []).map((l) => `<p class="after-line">${esc(l)}</p>`).join('');
    el.innerHTML = `
      <header class="chapter-head">
        <p class="chapter-num">[${num}]</p>
        <h2 data-title="${esc(sec.title.toLowerCase())}">${esc(sec.title.toLowerCase())}</h2>
        <p class="chapter-rule" aria-hidden="true"></p>
      </header>
      <div class="lines">${sec.lines.map((l) => `<p>${esc(l)}</p>`).join('')}</div>
      ${sec.scene !== 'none' ? `<div class="scene">${sceneHtml(sec)}</div>${hint}` : ''}
      ${after ? `<div class="after">${after}</div>` : ''}`;
    el.__sec = sec;
    container.append(el);
  });
  const end = document.createElement('footer');
  end.className = 'the-end';
  end.innerHTML = `<p>[end]</p><button type="button" class="restart">read it again</button>`;
  container.append(end);
  end.querySelector('.restart').addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  return { sections: [...container.querySelectorAll('.chapter')] };
}

function sceneHtml(sec) {
  switch (sec.scene) {
    case 'typing':
      return `
        <div class="term">
          <p class="term-head"><span>new message</span><span class="term-dot"></span></p>
          <p class="term-line"><span class="term-prompt">&gt;</span><input class="term-input" type="text" maxlength="60" spellcheck="false" autocomplete="off" placeholder="say hi…" /></p>
          <p class="critic">&nbsp;</p>
          <p class="sent"></p>
        </div>`;
    case 'thoughts':
      return `
        <div class="thoughts-stage">
          <ul class="exchange">${sec.exchange.map((l, i) => `<li class="${i % 2 ? 'them' : 'you'}">${esc(l)}</li>`).join('')}</ul>
        </div>`;
    case 'wordfield':
      return `<div class="wordfield" aria-hidden="true"></div>`;
    case 'replies':
      return `
        <div class="replies-stage">
          <div class="whatifs" aria-hidden="true"></div>
          <ul class="replies">${sec.replies
            .map(([said, heard]) => `<li class="reply" data-said="${esc(said)}" data-heard="${esc(heard)}"><p class="reply-big">${esc(said)}</p><p class="reply-small">&nbsp;</p></li>`)
            .join('')}</ul>
        </div>`;
    case 'clock':
      return clockHtml();
    case 'breakout':
      return `
        <div class="breakout">
          <div class="breakout-under">${sec.missed.map((l) => `<p class="missed">${esc(l)}</p>`).join('')}</div>
          <canvas class="breakout-net"></canvas>
          <button class="again" type="button">again</button>
        </div>`;
    case 'breathe':
      return `
        <div class="breathe-stage">
          <div class="phone">
            <div class="phone-top"><span>them</span><span>08:41</span></div>
            <div class="phone-msg">${[...sec.message].map((c) => `<span class="mc">${esc(c)}</span>`).join('')}</div>
            <div class="phone-breath">
              <svg viewBox="-40 -40 80 80" aria-hidden="true">
                <circle r="30" class="track"/>
                <circle r="30" class="ring" transform="rotate(-90)"/>
                <circle r="12" class="core"/>
              </svg>
              <p><span class="breath-label">hold to breathe in</span><span class="breath-count">0 / 3</span></p>
            </div>
          </div>
          <ul class="assumptions">${sec.assumptions
            .map(([a, b]) => `<li class="assume" data-a="${esc(a)}" data-b="${esc(b)}"><span class="assume-tag">assumption</span><p class="assume-line">${esc(a)}</p></li>`)
            .join('')}</ul>
        </div>`;
    case 'lean':
      return `
        <div class="lean">
          <svg class="lean-svg" viewBox="0 0 400 500" aria-hidden="true">
            <path class="lean-figure"/>
            <path class="lean-soft" visibility="hidden"/>
          </svg>
          <div class="lean-meter"><span></span></div>
        </div>`;
    default:
      return '';
  }
}

function clockHtml() {
  let ticks = '';
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const long = i % 5 === 0;
    const r1 = long ? 84 : 92;
    ticks += `<line class="${long ? 'long' : ''}" x1="${(Math.sin(a) * r1).toFixed(1)}" y1="${(-Math.cos(a) * r1).toFixed(1)}" x2="${(Math.sin(a) * 96).toFixed(1)}" y2="${(-Math.cos(a) * 96).toFixed(1)}"/>`;
  }
  return `
    <div class="clock-wrap">
      <svg class="clock" viewBox="-110 -110 220 220" aria-hidden="true">
        <circle r="104" class="face"/>
        <g class="ticks">${ticks}</g>
        <line class="hour" x1="0" y1="10" x2="0" y2="-48"/>
        <line class="minute" x1="0" y1="14" x2="0" y2="-80"/>
        <circle class="grip" cx="0" cy="-80" r="7"/>
        <rect x="-3" y="-3" width="6" height="6" class="pin"/>
      </svg>
      <div class="clock-side">
        <p class="clock-time">23:00</p>
        <p class="clock-line">&nbsp;</p>
      </div>
    </div>`;
}

// ===================== behaviour =====================

const RULE_CHARS = '░▒▓█▓▒░';

function buildChapters({ onSection }) {
  document.querySelectorAll('.chapter').forEach((section) => {
    ScrollTrigger.create({
      trigger: section,
      start: 'top center',
      end: 'bottom center',
      onToggle: (self) => self.isActive && onSection(section.dataset.id),
    });
    heading(section);
    lines(section);
    const sec = section.__sec;
    const scene = section.querySelector('.scene');
    if (!scene) return;
    const done = () => revealAfter(section);
    const build = { typing, thoughts, wordfield, replies, clock, breakout, breathe, lean }[sec.scene];
    build?.(section, scene, sec, done);
  });
  calmBackground();
}

// the page calms down from the turning point on
function calmBackground() {
  const section = document.getElementById('chapter-turning');
  if (!section) return;
  gsap.to(document.body, { '--page': '#0d1614', ease: 'none', scrollTrigger: { trigger: section, start: 'top 80%', end: 'top 20%', scrub: true } });
}

// lines that appear once a scene is done
function revealAfter(section) {
  const lines = section.querySelectorAll('.after-line');
  if (!lines.length || section.classList.contains('done')) return;
  section.classList.add('done');
  gsap.fromTo(lines, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 1, stagger: 0.4, delay: 0.6, ease: 'power2.out' });
}

// runs fn on every frame, but only while the element is on screen
function whileVisible(el, fn) {
  let on = false;
  ScrollTrigger.create({ trigger: el, start: 'top bottom', end: 'bottom top', onToggle: (self) => (on = self.isActive) });
  gsap.ticker.add((time, delta) => on && fn(time, Math.min(0.05, delta / 1000)));
}

// ---------- chapter titles: scramble in, ASCII rule draws out ----------
function heading(section) {
  const head = section.querySelector('.chapter-head');
  const h2 = head.querySelector('h2');
  const rule = head.querySelector('.chapter-rule');
  const tl = gsap.timeline({ paused: true });
  tl.from(head.querySelector('.chapter-num'), { opacity: 0, duration: 0.3 })
    .to(h2, { duration: 1.1, scrambleText: { text: h2.dataset.title, chars: '░▒▓/\\|_-=+*#', revealDelay: 0.2, speed: 0.5 }, ease: 'none' }, 0)
    .to(
      { n: 0 },
      {
        n: 40,
        duration: 1,
        ease: 'power2.out',
        onUpdate() {
          const n = Math.round(this.targets()[0].n);
          let s = '';
          for (let i = 0; i < n; i++) s += i > n - 4 ? RULE_CHARS[(i + n) % 7] : '─';
          rule.textContent = s;
        },
      },
      0.1
    );
  ScrollTrigger.create({ trigger: head, start: 'top 85%', onEnter: () => tl.restart(), onLeaveBack: () => tl.pause(0) });
}

// ---------- the short text: lines slide up ----------
function lines(section) {
  section.querySelectorAll('.lines p').forEach((p) => {
    const split = SplitText.create(p, { type: 'lines', linesClass: 'line', mask: 'lines' });
    gsap.from(split.lines, {
      yPercent: 100,
      opacity: 0,
      duration: 0.8,
      stagger: 0.1,
      ease: 'power3.out',
      scrollTrigger: { trigger: p, start: 'top 88%', toggleActions: 'play none none reverse' },
    });
  });
}

// ---------- 02 typing: your head keeps deleting your first line ----------
function typing(section, scene, sec, done) {
  const input = scene.querySelector('.term-input');
  const critic = scene.querySelector('.critic');
  const sent = scene.querySelector('.sent');
  let tries = 0;
  let busy = false;
  gsap.set(critic, { opacity: 0 });

  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || busy || !input.value.trim()) return;
    e.preventDefault();
    const text = input.value;
    if (tries < sec.critic.length) {
      // your head has notes: show them, then delete what you wrote, letter by letter
      busy = true;
      input.readOnly = true;
      gsap.set(critic, { opacity: 1 });
      gsap.to(critic, { duration: 0.9, scrambleText: { text: sec.critic[tries], chars: 'lowerCase', speed: 0.5 }, ease: 'none' });
      const tl = gsap.timeline({ delay: 1.1 });
      for (let i = text.length - 1; i >= 0; i--) tl.call(() => (input.value = text.slice(0, i)), null, '+=0.035');
      tl.call(() => {
        tries++;
        busy = false;
        input.readOnly = false;
        input.placeholder = tries < sec.critic.length ? 'try again…' : 'fine. just send something.';
        input.focus();
      });
    } else {
      // you finally send it, but the moment's gone
      input.value = '';
      input.disabled = true;
      sent.textContent = text;
      gsap.to(critic, { opacity: 0, duration: 0.4 });
      gsap.fromTo(sent, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.6, ease: 'power2.out' });
      gsap.to(sent, { opacity: 0.25, duration: 2, delay: 1.5 });
      scene.querySelector('.term').classList.add('settled');
      done();
    }
  });
  // click anywhere on the box to start typing
  scene.addEventListener('click', () => !input.disabled && input.focus());
}

// ---------- 03 thoughts: push them away, they creep back ----------
function thoughts(section, scene, sec, done) {
  const stage = scene.querySelector('.thoughts-stage');
  const exchange = stage.querySelector('.exchange');
  const N = 34;
  const items = [];
  for (let i = 0; i < N; i++) {
    const el = document.createElement('span');
    el.className = 'thought';
    el.textContent = sec.thoughts[i % sec.thoughts.length];
    if (i % 5 === 0) el.classList.add('hot');
    stage.append(el);
    items.push({ el, x: 0, y: 0, vx: 0, vy: 0, hx: 0, hy: 0, w: 0, seed: i * 1.37 });
  }
  const mouse = { x: -1e4, y: -1e4 };
  stage.addEventListener('pointermove', (e) => {
    const r = stage.getBoundingClientRect();
    mouse.x = e.clientX - r.left;
    mouse.y = e.clientY - r.top;
  });
  stage.addEventListener('pointerleave', () => (mouse.x = mouse.y = -1e4));

  let W = 0;
  let H = 0;
  function layout() {
    W = stage.clientWidth;
    H = stage.clientHeight;
    items.forEach((t, i) => {
      t.w = t.el.offsetWidth;
      // home: crowding the conversation in the middle
      const a = i * 2.39996;
      const r = 0.12 + ((i * 37) % 100) / 300;
      t.hx = W / 2 + Math.cos(a) * r * W;
      t.hy = H / 2 + Math.sin(a) * r * H * 1.2;
      // start out at the edges
      if (!t.x) {
        t.x = i % 2 ? -100 : W + 100;
        t.y = ((i * 53) % 100) / 100 * H;
      }
    });
  }
  new ResizeObserver(layout).observe(stage);
  layout();

  let pushed = 0;
  whileVisible(stage, (time, dt) => {
    let crowd = 0;
    for (const t of items) {
      // creep back toward the conversation, wandering a little
      const wx = Math.sin(time * 0.6 + t.seed) * 20;
      const wy = Math.cos(time * 0.5 + t.seed * 1.3) * 14;
      t.vx += (t.hx + wx - t.x) * 0.35 * dt;
      t.vy += (t.hy + wy - t.y) * 0.35 * dt;
      // pushed away by the cursor
      const dx = t.x - mouse.x;
      const dy = t.y - mouse.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d < 170) {
        const f = (1 - d / 170) * 2600 * dt;
        t.vx += (dx / d) * f;
        t.vy += (dy / d) * f;
        pushed += dt * (1 - d / 170);
      }
      t.vx *= 0.92;
      t.vy *= 0.92;
      t.x += t.vx * dt;
      t.y += t.vy * dt;
      t.el.style.transform = `translate(${(t.x - t.w / 2).toFixed(1)}px, ${t.y.toFixed(1)}px)`;
      if (Math.abs(t.x - W / 2) < W * 0.22 && Math.abs(t.y - H / 2) < H * 0.3) crowd++;
    }
    // the more thoughts crowd in, the harder it is to follow the conversation
    const c = crowd / N;
    exchange.style.opacity = (1 - c * 0.75).toFixed(2);
    exchange.style.filter = `blur(${(c * 2.5).toFixed(2)}px)`;
    if (pushed > 3) done();
  });
}

// ---------- 03 word field: the conversation, buried in noise, cleared by scrolling ----------
const FIELD_COLORS = ['#ff2a1f', '#a8d5c3', '#f2c94c', '#e6e4dd', '#7aa2ff'];
// text colour that stays readable on each block: dark on light blocks, light on dark ones
const textOn = (hex) => {
  const v = parseInt(hex.slice(1), 16);
  const lum = (0.2126 * ((v >> 16) & 255) + 0.7152 * ((v >> 8) & 255) + 0.0722 * (v & 255)) / 255;
  return lum > 0.45 ? '#0b0b0d' : '#f4f2ec';
};
function wordfield(section, scene, sec, done) {
  const field = scene.querySelector('.wordfield');
  const noise = sec.noise.split(/\s+/);
  let words = []; // { el, keep, a, w, seed, state }
  // the sequence, in seconds after the section comes into view
  const T = {
    blinkIn: 3, // words blink in, slowly, over this long
    sparseFrom: 3, // a few blocks at a time, slow, so you can read the thoughts
    chaosFrom: 7, // from here it speeds up...
    peak: 11, // ...until this: almost every word flickering
    wipeFrom: 11, // then words flicker out, one by one...
    wipeFor: 2.6, // ...over this long
    clearAt: 14, // the conversation flashes and stays
  };
  let t = 0;
  let phase = 0; // flicker clock: runs faster as it gets more intense
  let playing = false;

  // fill the screen with rows of words; the conversation lines sit in a few of the rows
  function build() {
    field.innerHTML = '';
    words = [];
    const probe = document.createElement('span');
    probe.className = 'fw';
    probe.textContent = 'mmmmmmmmmm';
    field.append(probe);
    const cw = (probe.getBoundingClientRect().width - 2) / 10; // monospace: width of one character
    const lh = Math.ceil(probe.getBoundingClientRect().height) + 4; // row height
    probe.remove();
    const cols = Math.floor(field.clientWidth / (cw + 0.3)); // a little slack for the borders
    const rows = Math.floor(field.clientHeight / lh);
    // which rows hold the conversation, and where in the row it starts
    const lineRows = new Map(sec.exchange.map((line, i) => {
      const row = Math.round(rows * (0.28 + i * 0.14));
      const col = i % 2 ? Math.max(2, Math.floor(cols * 0.9) - line.length) : Math.floor(cols * 0.08);
      return [row, { line, col }];
    }));
    let n = 0;
    let s = 11;
    const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const add = (row, text, keep) => {
      const el = document.createElement('span');
      el.className = keep ? 'fw keep' : 'fw';
      el.textContent = text;
      row.append(el);
      const w = { el, keep, seed: rand(), state: '' };
      w.a = 0.2 + rand() * (T.blinkIn - 0.4); // when it blinks in
      w.w = T.wipeFrom + rand() * T.wipeFor; // when it flickers out
      words.push(w);
      return text.length + 1;
    };
    const fillNoise = (row, from, to) => {
      let c = from;
      while (c < to) {
        const word = noise[n++ % noise.length];
        if (c + word.length > to) break;
        c += add(row, word, false);
      }
      return c;
    };
    for (let r = 0; r < rows; r++) {
      const row = document.createElement('div');
      row.className = 'fw-row';
      row.style.height = `${lh}px`;
      field.append(row);
      const conv = lineRows.get(r);
      if (!conv) {
        fillNoise(row, 0, cols);
        continue;
      }
      let c = fillNoise(row, 0, conv.col);
      if (c < conv.col) row.append(' '.repeat(conv.col - c)), (c = conv.col);
      conv.line.split(' ').forEach((word) => (c += add(row, word, true)));
      fillNoise(row, c, cols);
    }
    draw();
  }

  // 0 → 1: how much of the field is lit up, and how fast it flickers
  const hash = (x) => {
    const v = Math.sin(x * 127.1 + 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  function intensity() {
    if (t < T.sparseFrom) return { density: 0, rate: 0 };
    if (t < T.chaosFrom) return { density: 0.06, rate: 1.2 }; // sparse and slow: read the thoughts
    const k = Math.min(1, (t - T.chaosFrom) / (T.peak - T.chaosFrom));
    return { density: 0.06 + 0.84 * k * k, rate: 1.2 + 14 * k * k }; // faster and faster
  }

  function draw() {
    const { density } = intensity();
    for (const w of words) {
      let state = 'on';
      let color = '';
      if (t < w.a) {
        state = 'off';
      } else if (t < w.a + 0.35) {
        state = Math.floor(t * 18 + w.seed * 10) % 2 ? 'on' : 'off'; // blinking in
      } else if (w.keep) {
        // the conversation: there all along, drowned out; at the end it's the only thing left
        state = t < T.clearAt ? 'on' : t < T.clearAt + 0.5 ? 'clear-flash' : 'clear';
      } else if (t >= w.w + 0.35) {
        state = 'gone';
      } else if (t >= w.w) {
        state = Math.floor(t * 22 + w.seed * 10) % 2 ? 'fill' : 'on'; // flickers into its own colour, then gone
      } else if (density > 0) {
        // a coloured block, on for a moment, then somewhere else
        const slot = Math.floor(phase + w.seed * 3);
        const h = hash(w.seed * 1000 + slot);
        if (h < density) {
          state = 'block';
          color = FIELD_COLORS[Math.floor(hash(w.seed * 77 + slot) * FIELD_COLORS.length)];
        }
      }
      const key = state + color;
      if (key === w.state) continue;
      w.state = key;
      w.el.className = `fw${w.keep ? ' keep' : ''} ${state}`;
      w.el.style.backgroundColor = color;
      w.el.style.color = color ? textOn(color) : '';
    }
  }

  function reset() {
    t = 0;
    phase = 0;
    playing = false;
    words.forEach((w) => (w.state = ''));
    draw();
  }

  new ResizeObserver(() => build()).observe(field);
  // plays once the section is in view; scrolling back above it resets it
  ScrollTrigger.create({
    trigger: section,
    start: 'top 35%',
    onEnter: () => (playing = true),
    onLeaveBack: reset,
  });
  gsap.ticker.add((time, delta) => {
    if (!playing) return;
    const dt = Math.min(0.05, delta / 1000);
    t += dt;
    phase += intensity().rate * dt;
    draw();
    if (t > T.clearAt + 1) {
      playing = false;
      done();
    }
  });
}

// ---------- 04 replies: hover to hear what your head makes of it ----------
function replies(section, scene, sec, done) {
  const whatifs = scene.querySelector('.whatifs');
  let hovering = 0;
  let heard = 0;
  scene.querySelectorAll('.reply').forEach((li) => {
    const big = li.querySelector('.reply-big');
    const small = li.querySelector('.reply-small');
    const to = (text) => gsap.to(big, { duration: 1, scrambleText: { text, chars: 'lowerCase', revealDelay: 0.2, speed: 0.5 }, ease: 'none', overwrite: true });
    li.addEventListener('pointerenter', () => {
      hovering++;
      li.classList.add('heard');
      to(li.dataset.heard);
      small.textContent = `they said: ${li.dataset.said}`;
      if (!li.dataset.seen) {
        li.dataset.seen = '1';
        if (++heard === sec.replies.length) done();
      }
    });
    li.addEventListener('pointerleave', () => {
      hovering = Math.max(0, hovering - 1);
      li.classList.remove('heard');
      to(li.dataset.said);
    });
  });
  // "what if"s pile up while you dwell on a reply
  let count = 0;
  let acc = 0;
  whileVisible(scene, (time, dt) => {
    if (!hovering || count > 60) return;
    acc += dt;
    if (acc < 0.25) return;
    acc = 0;
    const w = document.createElement('span');
    w.textContent = 'what if';
    if (count % 6 === 5) w.className = 'hot';
    const a = count * 2.4;
    const r = 6 + count * 0.75;
    w.style.left = `${50 + Math.cos(a) * r}%`;
    w.style.top = `${50 + Math.sin(a) * r * 0.9}%`;
    w.style.transform = `translate(-50%, -50%) rotate(${((count * 37) % 40) - 20}deg)`;
    whatifs.append(w);
    gsap.from(w, { opacity: 0, scale: 0.4, duration: 0.6, ease: 'back.out(2)' });
    count++;
  });
}

// ---------- 05 clock: drag it through the night ----------
function clock(section, scene, sec, done) {
  const svg = scene.querySelector('.clock');
  const hour = scene.querySelector('.hour');
  const minute = scene.querySelector('.minute');
  const grip = scene.querySelector('.grip');
  const timeEl = scene.querySelector('.clock-time');
  const lineEl = scene.querySelector('.clock-line');
  const toMin = (t) => {
    const [h, m] = t.split(':').map(Number);
    return (h < 12 ? h + 24 : h) * 60 + m;
  };
  const START = 23 * 60;
  const END = toMin(sec.clock[sec.clock.length - 1][0]) + 8;
  let minutes = START;
  let lastLine = '';

  function draw() {
    const m = minutes;
    minute.setAttribute('transform', `rotate(${(m % 60) * 6})`);
    grip.setAttribute('transform', `rotate(${(m % 60) * 6})`);
    hour.setAttribute('transform', `rotate(${((m / 60) % 12) * 30})`);
    timeEl.textContent = `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`;
    const current = [...sec.clock].reverse().find(([t]) => toMin(t) <= m);
    const text = current ? current[1] : '';
    if (text !== lastLine) {
      lastLine = text;
      gsap.to(lineEl, { duration: 0.8, scrambleText: { text: text || ' ', chars: '·:;~', speed: 0.6 }, ease: 'none', overwrite: true });
    }
    section.style.setProperty('--night', clamp01((m - START) / (END - START)).toFixed(3));
    if (m >= END - 8) done();
  }
  draw();

  // drag: the minute hand follows the angle of the pointer around the centre
  let dragging = false;
  let lastAngle = 0;
  const angleOf = (e) => {
    const r = svg.getBoundingClientRect();
    return Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2))) * (180 / Math.PI);
  };
  svg.addEventListener('pointerdown', (e) => {
    dragging = true;
    lastAngle = angleOf(e);
    svg.setPointerCapture(e.pointerId);
    svg.classList.add('dragging');
  });
  svg.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const a = angleOf(e);
    let d = a - lastAngle;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    lastAngle = a;
    minutes = Math.max(START, Math.min(END, minutes + d / 6));
    draw();
  });
  const stop = () => ((dragging = false), svg.classList.remove('dragging'));
  svg.addEventListener('pointerup', stop);
  svg.addEventListener('pointercancel', stop);
}

// ---------- 06 break out: push into a net of dots (mouse version of demo 09) ----------
function breakout(section, scene, sec, done) {
  const box = scene.querySelector('.breakout');
  const canvas = scene.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const missed = [...scene.querySelectorAll('.missed')];
  const again = scene.querySelector('.again');
  const CELL = 14;
  let W = 0;
  let H = 0;
  let pts = null;
  const hand = { x: 0, y: 0, tx: 0, ty: 0, inside: false, down: false, n: 0, active: 0 };
  const st = { tear: 0, broken: false, burst: 0 };
  const fg = [230, 228, 221];
  const ac = [255, 42, 31];

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = box.clientWidth;
    H = box.clientHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cols = Math.ceil(W / CELL) + 1;
    const rows = Math.ceil(H / CELL) + 1;
    const n = cols * rows;
    pts = { cols, rows, ox: new Float32Array(n), oy: new Float32Array(n), vx: new Float32Array(n), vy: new Float32Array(n), gone: new Uint8Array(n) };
  }
  new ResizeObserver(resize).observe(box);
  resize();

  box.addEventListener('pointermove', (e) => {
    const r = box.getBoundingClientRect();
    hand.tx = e.clientX - r.left;
    hand.ty = e.clientY - r.top;
    hand.inside = true;
  });
  box.addEventListener('pointerleave', () => ((hand.inside = false), (hand.down = false)));
  box.addEventListener('pointerdown', (e) => e.target !== again && (hand.down = true));
  window.addEventListener('pointerup', () => (hand.down = false));
  again.addEventListener('click', () => {
    st.tear = 0;
    st.broken = false;
    st.burst = 0;
    hand.n = 0;
    pts.gone.fill(0);
    pts.ox.fill(0);
    pts.oy.fill(0);
    box.classList.remove('out');
    gsap.set(missed, { opacity: 0, y: 10 });
  });
  gsap.set(missed, { opacity: 0, y: 10 });

  function snap() {
    st.broken = true;
    box.classList.add('out');
    gsap.to(st, { burst: Math.hypot(W, H), duration: 1.1, ease: 'expo.out' });
    gsap.to(missed, { opacity: 1, y: 0, duration: 0.9, stagger: 0.35, delay: 0.6, ease: 'power2.out' });
    missed.forEach((m, i) => gsap.from(m, { delay: 0.6 + i * 0.35, duration: 1.2, scrambleText: { text: m.textContent, chars: 'lowerCase', speed: 0.5 } }));
    done();
  }

  whileVisible(box, (time, dt) => {
    hand.x += (hand.tx - hand.x) * Math.min(1, dt * 14);
    hand.y += (hand.ty - hand.y) * Math.min(1, dt * 14);
    hand.active += ((hand.inside ? 1 : 0) - hand.active) * Math.min(1, dt * 6);
    // the net only gives slowly while you push, and pushes back when you let go
    if (!st.broken) {
      if (hand.down && hand.inside) hand.n = Math.min(1, hand.n + dt * 0.35 * (1 - 0.5 * hand.n));
      else hand.n = Math.max(0, hand.n - dt * 0.25);
      if (hand.n >= 0.98) st.tear = Math.min(1, st.tear + dt / 1.6);
      else st.tear = Math.max(0, st.tear - dt / 3);
      if (st.tear >= 1) snap();
    }
    const heat = smooth(hand.n) * 0.85 + st.tear * 0.15;
    const handR = 46 * (1 + hand.n * 0.35);
    const netR = handR * 3.2;
    ctx.clearRect(0, 0, W, H);
    const LEVELS = 10;
    const paths = Array.from({ length: LEVELS + 1 }, () => new Path2D());
    const dim = new Path2D();
    const flying = new Path2D();
    for (let r = 0; r < pts.rows; r++) {
      for (let c = 0; c < pts.cols; c++) {
        const i = r * pts.cols + c;
        const hx = c * CELL;
        const hy = r * CELL;
        if (st.broken && !pts.gone[i] && Math.hypot(hx - hand.x, hy - hand.y) < st.burst) {
          pts.gone[i] = 1;
          const a = Math.atan2(hy - hand.y, hx - hand.x) + (Math.random() - 0.5) * 0.6;
          const sp = 300 + Math.random() * 500;
          pts.vx[i] = Math.cos(a) * sp;
          pts.vy[i] = Math.sin(a) * sp;
        }
        if (pts.gone[i]) {
          pts.ox[i] += pts.vx[i] * dt;
          pts.oy[i] += pts.vy[i] * dt;
          pts.vx[i] *= 0.97;
          pts.vy[i] *= 0.97;
          const life = 1 - Math.min(1, Math.hypot(pts.ox[i], pts.oy[i]) / 260);
          if (life > 0.05) flying.rect(hx + pts.ox[i] - 2, hy + pts.oy[i] - 2, 4 * life, 4 * life);
          continue;
        }
        const dx = hx - hand.x;
        const dy = hy - hand.y;
        const d = Math.hypot(dx, dy) || 1;
        const inHand = smooth(1 - (d - handR) / CELL) * hand.active;
        const fall = smooth(1 - d / netR) * hand.active;
        let tx = d > handR ? (dx / d) * fall * hand.n * 18 : 0;
        let ty = d > handR ? (dy / d) * fall * hand.n * 18 : 0;
        if (hand.n > 0.7) {
          const sh = (hand.n - 0.7) * 8 * fall;
          tx += (Math.random() - 0.5) * sh;
          ty += (Math.random() - 0.5) * sh;
        }
        pts.ox[i] += (tx - pts.ox[i]) * Math.min(1, dt * 12);
        pts.oy[i] += (ty - pts.oy[i]) * Math.min(1, dt * 12);
        const noise = (Math.sin(hx * 0.03 + time * 0.6) * Math.cos(hy * 0.028 - time * 0.8) + 1) * 0.5;
        const amount = Math.max(inHand * (0.5 + 0.5 * hand.active), fall * hand.n * 0.4, noise * 0.18);
        const size = CELL * (0.12 + 0.75 * amount);
        const x = hx + pts.ox[i] - size / 2;
        const y = hy + pts.oy[i] - size / 2;
        const h = Math.max(inHand, fall) * heat;
        if (amount < 0.2 && h < 0.05) dim.rect(x, y, size, size);
        else paths[Math.round(Math.pow(h, 1.6) * LEVELS)].rect(x, y, size, size);
      }
    }
    ctx.fillStyle = `rgba(${fg}, 0.4)`;
    ctx.fill(dim);
    paths.forEach((p, l) => {
      const k = l / LEVELS;
      ctx.fillStyle = `rgb(${fg.map((v, j) => Math.round(v + (ac[j] - v) * k))})`;
      ctx.fill(p);
    });
    ctx.fillStyle = `rgba(${ac}, 0.8)`;
    ctx.fill(flying);
  });
}

// ---------- 07 breathe to read, then check each assumption ----------
function breathe(section, scene, sec, done) {
  const stage = scene.querySelector('.breathe-stage');
  const chars = [...scene.querySelectorAll('.mc')];
  const ring = scene.querySelector('.ring');
  const core = scene.querySelector('.core');
  const label = scene.querySelector('.breath-label');
  const count = scene.querySelector('.breath-count');
  const items = [...scene.querySelectorAll('.assume')];
  const per = Math.ceil(chars.length / 3);
  let breaths = 0;
  let p = 0; // 0 = empty lungs, 1 = full
  let peaked = false;
  let holding = false;

  gsap.set(items, { opacity: 0, x: -10 });
  const reveal = () => {
    count.textContent = `${Math.min(breaths, 3)} / 3`;
    chars.forEach((c, i) => c.classList.toggle('on', i < breaths * per));
    if (breaths === 3) {
      stage.classList.add('read');
      label.textContent = 'read';
      gsap.to(items, { opacity: 1, x: 0, duration: 0.7, stagger: 0.2, delay: 0.8, ease: 'power2.out' });
    }
  };

  // hold = breathe in (4 s to full), let go = breathe out (6 s to empty)
  scene.addEventListener('pointerdown', (e) => !e.target.closest('.assume') && (holding = true));
  window.addEventListener('pointerup', () => (holding = false));
  let inView = false;
  ScrollTrigger.create({ trigger: scene, start: 'top 80%', end: 'bottom 20%', onToggle: (self) => (inView = self.isActive) });
  window.addEventListener('keydown', (e) => {
    if (e.key === ' ' && inView && !(e.target instanceof HTMLInputElement)) {
      e.preventDefault();
      holding = true;
    }
  });
  window.addEventListener('keyup', (e) => e.key === ' ' && (holding = false));

  gsap.set(core, { transformOrigin: '50% 50%' });
  whileVisible(scene, (time, dt) => {
    if (breaths >= 3) return;
    p = clamp01(p + (holding ? dt / 4 : -dt / 6));
    if (p > 0.85) peaked = true;
    if (peaked && p < 0.08) {
      peaked = false;
      breaths++;
      reveal();
    }
    label.textContent = holding ? (p >= 1 ? 'let go, breathe out' : 'breathe in') : p > 0.05 ? 'breathe out' : 'hold to breathe in';
    gsap.set(ring, { drawSVG: `0% ${(p * 100).toFixed(1)}%` });
    gsap.set(core, { scale: 0.6 + p * 0.5 });
  });
  reveal();

  // click an assumption to see what was actually going on
  let flipped = 0;
  items.forEach((li) => {
    li.addEventListener('click', () => {
      if (li.classList.contains('real')) return;
      li.classList.add('real');
      li.querySelector('.assume-tag').textContent = 'actually';
      gsap.to(li.querySelector('.assume-line'), { duration: 1.2, scrambleText: { text: li.dataset.b, chars: 'lowerCase', revealDelay: 0.3, speed: 0.4 }, ease: 'none' });
      if (++flipped === items.length) done();
    });
  });
  // for testing: click the phone to skip a breath
  scene.querySelector('.phone').addEventListener('dblclick', () => breaths < 3 && (breaths++, reveal()));
}

// ---------- 08 lean in: the rough figure softens (MorphSVG) ----------
const SOFT = [
  'M200,80 C239,80 270,111 270,150 C270,189 239,220 200,220 C161,220 130,189 130,150 C130,111 161,80 200,80 Z',
  'M200,268 C282,268 345,330 350,480 L50,480 C55,330 118,268 200,268 Z',
].join(' ');
function roughShape() {
  let s = 7;
  const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const head = [];
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 - Math.PI / 2;
    const r = 70 * (i % 2 ? 0.72 + rand() * 0.15 : 1.12 + rand() * 0.3);
    head.push(`${(200 + Math.cos(a) * r).toFixed(1)},${(150 + Math.sin(a) * r).toFixed(1)}`);
  }
  const body = [];
  for (let i = 0; i <= 22; i++) {
    const t = i / 22;
    const y = 480 - Math.sin(t * Math.PI) * 215 + (i % 2 ? 18 + rand() * 22 : -10 - rand() * 26);
    body.push(`${(40 + t * 320).toFixed(1)},${Math.min(480, y).toFixed(1)}`);
  }
  return `M${head.join(' L')} Z M${body.join(' L')} L360,480 L40,480 Z`;
}

function lean(section, scene, sec, done) {
  const figure = scene.querySelector('.lean-figure');
  const soft = scene.querySelector('.lean-soft');
  const meter = scene.querySelector('.lean-meter span');
  figure.setAttribute('d', roughShape());
  soft.setAttribute('d', SOFT);
  const tl = gsap
    .timeline({ paused: true })
    .to(figure, { morphSVG: { shape: soft }, duration: 1, ease: 'none' })
    .fromTo(figure, { fill: '#2a1214', stroke: '#ff2a1f' }, { fill: '#e8dccb', stroke: '#e8dccb', duration: 1, ease: 'none' }, 0)
    .fromTo(scene.querySelector('.lean-svg'), { scale: 0.75, filter: 'blur(1.5px)' }, { scale: 1, filter: 'blur(0px)', duration: 1, ease: 'none' }, 0)
    .fromTo(meter, { scaleX: 0 }, { scaleX: 1, duration: 1, ease: 'none' }, 0);
  const to = gsap.quickTo(tl, 'progress', { duration: 0.7, ease: 'power2.out' });
  whileVisible(scene, () => {
    to(clamp01(store.get().signals.closeness));
    if (tl.progress() > 0.85) done();
  });
}

// hints follow the input mode
function updateHints(mode) {
  document.querySelectorAll('.hint').forEach((h) => {
    const t = mode === 'camera' ? h.dataset.hintCamera : h.dataset.hintMouse;
    if (t) h.textContent = t;
  });
}
