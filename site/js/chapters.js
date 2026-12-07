// Text + animations for every chapter. Each chapter plays its animation when it comes
// into view (main.js calls Chapters.enter / Chapters.leave). Durations are multiplied by
// the tempo (1 = video, slower for presenting live).

const Chapters = (() => {
  let T = () => 1;
  const $ = (sel, root = document) => root.querySelector(sel);
  const timelines = {};

  // ---------- filling in the text ----------
  function fill(id, data) {
    const section = document.getElementById(id);
    const label = $('.label', section);
    if (label) label.dataset.text = `[${data.num}] ${data.label}`;
    const lines = $('.lines', section);
    if (lines && data.lines && id !== 'builds') {
      lines.innerHTML = data.lines.map((l) => `<p>${l}</p>`).join('');
    }
  }

  // label scrambles in, lines slide up one by one
  // (slow enough to read along; nothing should feel like it's rushing you)
  function textIn(section, { stagger = 1.5 } = {}) {
    const tl = gsap.timeline();
    const label = $('.label', section);
    if (label) tl.to(label, { duration: 0.9 * T(), scrambleText: { text: label.dataset.text, chars: '░▒▓/\\|_-=+*#', speed: 0.6 }, ease: 'none' }, 0);
    section.querySelectorAll('.lines p').forEach((p, i) => {
      // split again every time, so the lines are measured at the current layout and fonts
      p.__split?.revert();
      const split = (p.__split = SplitText.create(p, { type: 'lines', linesClass: 'line', mask: 'lines' }));
      tl.fromTo(split.lines, { yPercent: 100, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 1.1 * T(), stagger: 0.14 * T(), ease: 'power3.out' }, 0.4 * T() + i * stagger * T());
    });
    return tl;
  }
  function textReset(section) {
    const label = $('.label', section);
    if (label) label.textContent = '';
    section.querySelectorAll('.lines p').forEach((p) => p.__split && gsap.set(p.__split.lines, { yPercent: 100, opacity: 0 }));
  }

  // ---------- 03 · quick time events ----------
  // The screen around the text fills up with quick-time prompts (the logic of the word field in
  // app-v2): they blink in, then a few light up as blocks, slowly enough to read, then faster and
  // faster until almost everything flickers; then they flicker out one by one and only the text
  // is left. The text keeps a margin: nothing is ever behind it.
  const QTE_COLORS = ['#ff2a1f', '#e6e4dd', '#8a8882', '#5a5955'];
  const onColor = (hex) => (hex === '#ff2a1f' || hex === '#5a5955' ? '#f4f2ec' : '#0b0b0d');
  const hash = (x) => {
    const v = Math.sin(x * 127.1 + 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  function qte(section) {
    const field = $('.qte-layer', section);
    field.innerHTML = '';
    // Timed to reading (about 3 words a second with all this around it): the first paragraph
    // (~22 words) reads in ~7 s while the prompts flash slowly; the second paragraph comes in
    // then, and as it's being read (~14 words, ~4.5 s) the flashing speeds up to its peak.
    const READ1 = 7;
    const READ2 = 4.5;
    const tl = textIn(section, { stagger: READ1 });
    // the sequence, in seconds after the chapter comes into view (× tempo)
    const second = 0.4 + READ1; // when "Eventually it became…" comes in
    const Q = { blinkFrom: 0.6, blinkFor: 2.4, sparseFrom: 3, chaosFrom: second + 0.3, peak: second + READ2, wipeFrom: second + READ2, wipeFor: 1.8 };

    // measure a character, then lay out rows of prompts around the text
    const probeRow = document.createElement('div');
    probeRow.className = 'qf-row';
    probeRow.textContent = 'mmmmmmmmmmmmmmmmmmmm';
    field.append(probeRow);
    const cw = probeRow.getBoundingClientRect().width / 20;
    const lh = Math.ceil(probeRow.getBoundingClientRect().height) + 8;
    probeRow.remove();
    const sb = section.getBoundingClientRect();
    const tb = $('.text', section).getBoundingClientRect();
    const keepOut = { left: tb.left - sb.left - 64, right: tb.right - sb.left + 64, top: tb.top - sb.top - 40, bottom: tb.bottom - sb.top + 40 };
    const pad = 24;
    const cols = Math.floor((sb.width - pad * 2) / cw);
    const rows = Math.floor((sb.height - pad * 2) / lh);
    const prompts = STORY.qte.prompts;
    const words = [];
    let n = Math.floor(Math.random() * prompts.length);
    let seed = 7;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let r = 0; r < rows; r++) {
      const y = pad + r * lh;
      const row = document.createElement('div');
      row.className = 'qf-row';
      row.style.top = `${y}px`;
      row.style.left = `${pad}px`;
      field.append(row);
      // the stretches of this row that are free (not near the text)
      const blocked = y + lh > keepOut.top && y < keepOut.bottom;
      const spans = blocked
        ? [[0, Math.floor((keepOut.left - pad) / cw)], [Math.ceil((keepOut.right - pad) / cw), cols]]
        : [[0, cols]];
      let c = 0;
      for (const [from, to] of spans) {
        if (to - from < 6) continue;
        if (c < from) row.append(' '.repeat(from - c)), (c = from);
        const jitter = Math.floor(rand() * 4); // a bit of jitter at the start of each stretch
        row.append(' '.repeat(jitter));
        c += jitter;
        while (true) {
          const text = prompts[n++ % prompts.length];
          const len = text.length + 1; // + the block's padding
          if (c + len > to) break;
          const el = document.createElement('span');
          el.className = 'qf off';
          el.textContent = text;
          row.append(el);
          const gap = 2 + Math.floor(rand() * 3);
          row.append(' '.repeat(gap));
          c += len + gap;
          const sd = rand();
          words.push({ el, seed: sd, a: Q.blinkFrom + sd * Q.blinkFor, w: Q.wipeFrom + rand() * Q.wipeFor, key: 'off' });
        }
      }
    }

    const intensity = (t) => {
      if (t < Q.sparseFrom) return { density: 0, rate: 0 };
      if (t < Q.chaosFrom) return { density: 0.05, rate: 0.8 }; // a few at a time, slow: you can read them
      const k = Math.min(1, (t - Q.chaosFrom) / (Q.peak - Q.chaosFrom));
      return { density: 0.05 + 0.8 * k * k, rate: 0.8 + 13 * k * k }; // faster and faster
    };
    let phase = 0;
    let last = 0;
    const draw = (t) => {
      const { density, rate } = intensity(t);
      phase += Math.max(0, t - last) * rate;
      last = t;
      for (const w of words) {
        let state = 'on';
        let color = '';
        if (t < w.a) state = 'off';
        else if (t < w.a + 0.35) state = Math.floor(t * 16 + w.seed * 10) % 2 ? 'on' : 'off'; // blinking in
        else if (t >= w.w + 0.35) state = 'off';
        else if (t >= w.w) state = Math.floor(t * 20 + w.seed * 10) % 2 ? 'fill' : 'on'; // flickers out
        else if (density > 0) {
          const slot = Math.floor(phase + w.seed * 3);
          if (hash(w.seed * 1000 + slot) < density) {
            state = 'block';
            color = QTE_COLORS[Math.floor(hash(w.seed * 77 + slot) * QTE_COLORS.length)];
          }
        }
        const key = state + color;
        if (key === w.key) continue;
        w.key = key;
        w.el.className = `qf ${state}`;
        w.el.style.backgroundColor = color;
        w.el.style.color = color ? onColor(color) : '';
      }
    };
    const clock = { t: 0 };
    const end = Q.wipeFrom + Q.wipeFor + 0.5;
    tl.to(clock, { t: end, duration: end * T(), ease: 'none', onUpdate: () => draw(clock.t) }, 0);
    return tl;
  }

  // ---------- 04 · a social grave ----------
  // the bottom of the grave: a bed of roses (red heads, green stems), the only green in the
  // project. Built to fill the width of the grave; each rose's pieces share a class, so they
  // can bloom one by one.
  function roseBed(cols) {
    const height = 6; // rows
    const grid = Array.from({ length: height }, () => Array(cols).fill(null));
    const roses = [];
    for (let x = 1; x + 3 <= cols; x += 4 + Math.floor(Math.random() * 3)) {
      const h = 2 + Math.floor(Math.random() * 3); // stem length
      const top = height - 1 - h - 1;
      const i = roses.length;
      roses.push(i);
      const put = (row, col, ch, part) => {
        if (row >= 0 && col < cols) grid[row][col] = { ch, part, i };
      };
      put(top, x, '(', 'bloom');
      put(top, x + 1, '@', 'bloom');
      put(top, x + 2, ')', 'bloom');
      put(top + 1, x, '\\', 'stem');
      put(top + 1, x + 1, '|', 'stem');
      put(top + 1, x + 2, '/', 'stem');
      for (let r = top + 2; r < height; r++) put(r, x + 1, '|', 'stem');
    }
    const html = grid
      .map((row) => row.map((c) => (c ? `<span class="rose r${c.i} ${c.part}">${c.ch}</span>` : ' ')).join(''))
      .join('\n');
    return { html, count: roses.length };
  }

  // After the last sentence, the things I'd worry about type in, get deleted and get replaced
  // by the next one, faster and faster. Meanwhile the grave around the text gets dug deeper:
  // a line of ground above it, and walls on both sides that grow down with every new worry.
  function grave(section) {
    // time to read the second paragraph before the worries start
    const tl = textIn(section, { stagger: 2.8 });
    const growing = $('.growing', section);
    growing.innerHTML = `${STORY.grave.growing} <span class="typed"></span><span class="caret">▌</span>`;
    const typed = $('.typed', growing);
    const caret = $('.caret', growing);
    gsap.set(growing, { opacity: 0 });

    // the grave: the text sits in a hole; left and right of it is dirt, with what people say
    // about you buried in it. Every new worry digs the hole deeper.
    const pit = $('.pit', section);
    pit.innerHTML = '<pre class="dirt left"></pre><pre class="dirt right"></pre><pre class="dirt back"></pre>';
    const [dirtL, dirtR, dirtB] = pit.children;
    // measured relative to the section (it may still be scrolling into place)
    const sbox = section.getBoundingClientRect();
    const tb = $('.text', section).getBoundingClientRect();
    const box = { left: tb.left - sbox.left, right: tb.right - sbox.left, top: tb.top - sbox.top };
    const top = Math.max(16, box.top - 46);
    const ch = 8.4; // width of one character at 14px
    const rowH = 14;
    const hole = [box.left - 40, box.right + 40];
    const rowsMax = Math.floor((sbox.height - top) / rowH);
    const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const dirtBlock = (cols, seed, edge, withWords = true) => {
      const rows = [];
      for (let r = 0; r < rowsMax; r++) {
        let line = '';
        for (let c = 0; c < cols; c++) {
          const v = Math.sin(c * 0.9 + r * 1.7 + seed) + Math.sin(c * 0.37 - r * 0.6 + seed * 2) * 0.8 + Math.sin(c * 2.3 + r * 3.1) * 0.35;
          const nearEdge = edge === 'right' ? cols - 1 - c : edge === 'left' ? c : 99; // denser along the grave's wall
          const w = v + (nearEdge < 2 ? 0.8 : 0) + (r === 0 ? 0.6 : 0);
          line += w > 1 ? '▓' : w > 0.3 ? '▒' : w > -0.5 ? '░' : '·';
        }
        rows.push(line);
      }
      // bury the words: one every few rows, at a random spot, with a little space around it
      const html = rows.map(esc);
      if (!withWords) return html.join('\n');
      const words = STORY.grave.dirt;
      let wi = Math.floor(Math.random() * words.length);
      for (let r = 2; r < rowsMax; r += 3 + Math.floor(Math.random() * 3)) {
        const word = ` ${words[wi++ % words.length]} `;
        if (word.length > cols - 6) continue;
        const at = 3 + Math.floor(Math.random() * (cols - word.length - 6));
        const raw = rows[r];
        html[r] = esc(raw.slice(0, at)) + `<span class="said">${esc(word)}</span>` + esc(raw.slice(at + word.length));
      }
      return html.join('\n');
    };
    const colsL = Math.max(0, Math.floor(hole[0] / ch));
    const colsR = Math.max(0, Math.floor((sbox.width - hole[1]) / ch));
    dirtL.innerHTML = dirtBlock(colsL, 1, 'right');
    dirtR.innerHTML = dirtBlock(colsR, 4, 'left');
    // darker dirt behind the text, without words
    const colsB = Math.max(0, Math.ceil((hole[1] - hole[0]) / ch));
    dirtB.innerHTML = dirtBlock(colsB, 9, 'none', false);
    dirtB.style.left = `${hole[0]}px`;
    dirtL.style.left = `${hole[0] - colsL * ch}px`;
    dirtR.style.left = `${hole[1]}px`;
    [dirtL, dirtR, dirtB].forEach((d) => {
      d.style.top = `${top}px`;
      d.style.height = '0px';
    });
    const dig = (n) => [dirtL, dirtR, dirtB].forEach((d) => gsap.to(d, { height: Math.min(rowsMax, n) * rowH, duration: 0.4 * T(), ease: 'power2.out' }));
    // how many rows of dirt reach down to the bottom of an element
    const rowsTo = (el) => Math.ceil((el.getBoundingClientRect().bottom - section.getBoundingClientRect().top - top) / rowH) + 1;
    const firstPara = $('.lines p', section);
    // the grave is as deep as the first paragraph from the start, grows to fit the second
    // line when it comes in, then one row deeper for every worry that's typed
    [dirtL, dirtR, dirtB].forEach((d) => (d.style.height = `${Math.min(rowsMax, rowsTo(firstPara)) * rowH}px`));
    gsap.set(pit, { opacity: 0 });
    tl.to(pit, { opacity: 1, duration: 0.8 * T() }, 0.2 * T());

    const start = 0.4 + 6; // after the first paragraph (~30 words) has had time to be read
    tl.to(growing, { opacity: 1, duration: 0.5 * T() }, start * T());
    let depth = 0;
    tl.call(() => dig((depth = rowsTo(growing))), null, start * T()); // fits the second line
    tl.fromTo(caret, { opacity: 1 }, { opacity: 0, duration: 0.4, repeat: -1, yoyo: true, ease: 'steps(1)' }, start * T());

    // type, hold, delete, next: faster every time
    let t = start + 0.8;
    let charTime = 0.06;
    let hold = 1.2;
    const end = start + 10; // stop adding new worries here
    const phrases = STORY.grave.more;
    for (let i = 0; i < phrases.length && t < end; i++) {
      const phrase = phrases[i];
      tl.call(() => dig(++depth), null, t * T()); // one row deeper per worry
      for (let c = 1; c <= phrase.length; c++) {
        tl.call(() => (typed.textContent = phrase.slice(0, c)), null, t * T());
        t += charTime;
      }
      t += hold;
      const last = i === phrases.length - 1 || t + phrase.length * charTime * 0.5 > end;
      if (last) break;
      for (let c = phrase.length - 1; c >= 0; c--) {
        tl.call(() => (typed.textContent = phrase.slice(0, c)), null, t * T());
        t += charTime * 0.5;
      }
      charTime = Math.max(0.012, charTime * 0.8);
      hold = Math.max(0.12, hold * 0.7);
    }
    tl.call(() => (typed.textContent += '…'), null, (t + 0.2) * T());

    // the grave reaches the bottom: a skeleton lies there, with a few roses on it
    tl.call(() => dig(rowsMax), null, (t + 0.6) * T());
    // a bed of roses across the floor of the grave
    const bedEl = document.createElement('pre');
    bedEl.className = 'rosebed';
    const bed = roseBed(Math.floor((hole[1] - hole[0] - 16) / ch));
    bedEl.innerHTML = bed.html;
    pit.append(bedEl);
    bedEl.style.left = `${hole[0] + 8}px`;
    bedEl.style.top = `${top + rowsMax * rowH - bedEl.offsetHeight - 4}px`;
    // they bloom one by one, in a random order
    const order = [...Array(bed.count).keys()].sort(() => Math.random() - 0.5);
    order.forEach((i, k) => {
      const parts = bedEl.querySelectorAll(`.r${i}`);
      gsap.set(parts, { opacity: 0 });
      tl.to(parts, { opacity: 1, duration: 0.5 * T() }, (t + 1.2 + k * 0.18) * T());
    });
    return tl;
  }

  // ---------- 05 · the break-through words ----------
  function breakWords(section) {
    const words = $('.break-words', section);
    return gsap.timeline().fromTo(
      words,
      { opacity: 1, color: '#e6e4dd' },
      { duration: 1.8 * T(), scrambleText: { text: STORY.breakthrough.words, chars: '░▒▓/\\|_-=+*#', speed: 0.5 }, ease: 'none' }
    );
  }
  // the net tore: light floods in, the words go
  // then "seeing the sun" (06) appears right there, on the light, without scrolling
  function brokeThrough(section, { instant = false } = {}) {
    const light = $('.light', section);
    const words = $('.break-words', section);
    gsap.killTweensOf([light, words]);
    if (instant) {
      gsap.set(light, { opacity: 1 });
      gsap.set(words, { opacity: 0 });
      return showSun(0);
    }
    gsap.to(light, { opacity: 1, duration: 1.6 * T(), delay: 0.6 * T(), ease: 'sine.inOut' });
    gsap.to(words, { opacity: 0, duration: 0.4 * T() });
    showSun(1.6 * T());
  }
  function showSun(delay) {
    const el = document.getElementById('sun');
    timelines.sun?.kill();
    el.classList.add('on');
    textReset(el);
    gsap.set($('.sun-art', el), { opacity: 0 });
    timelines.sun = gsap.timeline({ delay }).add(sun(el));
  }
  function hideSun() {
    const el = document.getElementById('sun');
    timelines.sun?.kill();
    delete timelines.sun;
    el.classList.remove('on');
    textReset(el);
  }

  // ---------- 06 · the sun ----------
  function sunArt() {
    const R = 11;
    const rows = [];
    for (let y = -R - 4; y <= R + 4; y++) {
      let s = '';
      for (let x = -2 * R - 8; x <= 2 * R + 8; x++) {
        const d = Math.hypot(x / 2, y);
        const a = Math.atan2(y, x / 2);
        const ray = Math.abs(Math.sin(a * 6)) > 0.92;
        s += d < R * 0.55 ? '@' : d < R * 0.8 ? '%' : d < R ? '*' : d < R + 4 && ray ? (d < R + 2 ? '|' : '.') : ' ';
      }
      rows.push(s);
    }
    return rows.join('\n');
  }
  function sun(section) {
    const art = $('.sun-art', section);
    if (!art.textContent) art.textContent = sunArt();
    const tl = textIn(section, { stagger: 1.4 });
    tl.fromTo(art, { opacity: 0, yPercent: -20 }, { opacity: 1, yPercent: -50, duration: 2.4 * T(), ease: 'power2.out' }, 0);
    tl.to(art, { rotation: 4, duration: 6 * T(), ease: 'sine.inOut', yoyo: true, repeat: -1 }, 2.4 * T());
    return tl;
  }

  // ---------- 05 · getting older: eyes that follow you, then leave ----------
  // A few eyes blink open (like in 02) in the empty spaces next to the text when you arrive.
  // Their irises are golden yellow. They follow the cursor, and close and fade a few seconds
  // after the second paragraph ("People who accepted me…") has come in.
  const OLDER_EYE_SPOTS = [
    // [x, y] in % of the screen: top right and bottom left, where the text isn't
    [64, 16], [84, 30],
    [12, 66], [28, 82],
  ];
  let olderEyes = null;
  function older(section) {
    const tl = textIn(section);
    olderEyesStop();
    const layer = document.createElement('div');
    layer.className = 'older-eyes';
    section.prepend(layer);
    const sb = section.getBoundingClientRect();
    const eyes = OLDER_EYE_SPOTS.map(([x, y]) => {
      const el = document.createElement('div');
      el.className = 'older-eye';
      el.style.left = `${x}%`;
      el.style.top = `${y}%`;
      el.innerHTML = '<pre class="lids"></pre><pre class="iris"></pre>';
      layer.append(el);
      return { el, lids: el.children[0], iris: el.children[1], x: (x / 100) * sb.width, y: (y / 100) * sb.height, open: 0, px: 0, py: 0, wobble: Math.random() * 10 };
    });
    const mouse = { x: innerWidth / 2, y: innerHeight / 2 };
    const onMove = (e) => {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
    };
    window.addEventListener('pointermove', onMove);
    const draw = () => {
      for (const e of eyes) {
        // look at the cursor
        const dx = mouse.x - e.x;
        const dy = mouse.y - e.y;
        const d = Math.hypot(dx, dy) || 1;
        const k = Math.min(1, d / 260);
        e.px += ((dx / d) * 0.45 * k - e.px) * 0.18;
        e.py += ((dy / d) * 0.5 * k - e.py) * 0.18;
        const { rows, iris } = EyesScene.eyeRows(e);
        e.lids.textContent = rows.join('\n');
        e.iris.textContent = iris.join('\n');
      }
    };
    gsap.ticker.add(draw);
    olderEyes = { layer, draw, onMove };
    // blink open one after the other, with a little blink each, like in 02
    eyes.forEach((e, i) => {
      const at = (0.3 + i * 0.12) * T();
      tl.to(e, { open: 1, duration: 0.35 * T(), ease: 'power2.out' }, at);
      tl.to(e, { open: 0.1, duration: 0.08 * T(), yoyo: true, repeat: 1 }, at + 0.6 * T());
    });
    // and close, a while after "People who accepted me…" has come in (paragraph 2: 0.4 + 1.5 s)
    const closeAt = 0.4 + 1.5 + 4.1;
    eyes.forEach((e, i) => tl.to(e, { open: 0, duration: 0.3 * T(), ease: 'power2.in' }, (closeAt + i * 0.08) * T()));
    tl.to(layer, { opacity: 0, duration: 0.5 * T() }, (closeAt + eyes.length * 0.08 + 0.2) * T());
    tl.call(olderEyesStop, null, (closeAt + eyes.length * 0.08 + 0.8) * T());
    return tl;
  }
  function olderEyesStop() {
    if (!olderEyes) return;
    gsap.ticker.remove(olderEyes.draw);
    window.removeEventListener('pointermove', olderEyes.onMove);
    olderEyes.layer.remove();
    olderEyes = null;
  }

  // ---------- 07 · remnants (the figure, fog and eyes: js/mirror.js) ----------
  // The first two lines come in. The red line comes when it's time to clear your head; once
  // you have, it calms down to the normal colour and the last line comes in.
  const remnantLines = () => [...document.querySelectorAll('#remnants .lines p')];
  function remnants(section) {
    const tl = gsap.timeline();
    const label = $('.label', section);
    tl.to(label, { duration: 0.9 * T(), scrambleText: { text: label.dataset.text, chars: '░▒▓/\\|_-=+*#', speed: 0.6 }, ease: 'none' }, 0);
    const ps = remnantLines();
    ps.forEach((p) => {
      p.__split?.revert();
      p.__split = SplitText.create(p, { type: 'lines', linesClass: 'line', mask: 'lines' });
    });
    const lineIn = (p, at) => tl.fromTo(p.__split.lines, { yPercent: 100, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 1.1 * T(), stagger: 0.14 * T(), ease: 'power3.out' }, at * T());
    lineIn(ps[0], 0.4);
    lineIn(ps[1], 2.6);
    gsap.set([...ps[2].__split.lines, ...ps[3].__split.lines], { yPercent: 100, opacity: 0 });
    gsap.set(ps[2], { color: '' });
    // coming back to it
    if (MirrorScene.phase === 'rub') remnantsPrompt();
    if (MirrorScene.phase === 'clear') {
      gsap.set(ps[2].__split.lines, { yPercent: 0, opacity: 1 });
      remnantsEnd(0);
    }
    return tl;
  }
  // the red line, like the prompts in 02
  function remnantsPrompt() {
    const p = remnantLines()[2];
    if (!p?.__split) return;
    gsap.set(p, { color: '#b3241c' });
    gsap.to(p.__split.lines, { yPercent: 0, opacity: 1, duration: 0.9 * T(), stagger: 0.1 * T(), ease: 'power3.out' });
  }
  function remnantsEnd(after = 0) {
    const ps = remnantLines();
    if (!ps[3]?.__split) return;
    gsap.to(ps[2], { color: '#141416', duration: 1.6 * T(), delay: after * 0.4 }); // calms down
    gsap.to(ps[3].__split.lines, { yPercent: 0, opacity: 1, duration: 1.2 * T(), stagger: 0.14 * T(), ease: 'power3.out', delay: after });
  }

  // ---------- 08 · you can be you: a wall of friends ----------
  // The photos are pinned up one by one, slowly, around and behind the text: each one drops in
  // with a little swing, then its pin goes in.
  function you(section) {
    const tl = textIn(section, { stagger: 1.8 });
    const wall = $('.wall', section);
    wall.innerHTML = '';
    STORY.photos.forEach((ph, i) => {
      const card = document.createElement('figure');
      card.className = 'photo';
      card.style.left = `${ph.x}vw`;
      card.style.top = `${ph.y}vh`;
      card.style.fontSize = `${ph.size}px`;
      const pre = document.createElement('pre');
      pre.textContent = WALL_ASCII[ph.ascii]; // the photo as ASCII (js/wall-ascii.js)
      card.append(pre);
      card.insertAdjacentHTML('beforeend', '<span class="pin"></span>');
      wall.append(card);
      const at = (1.2 + i * 1.4) * T();
      tl.fromTo(card, { opacity: 0, y: -40, rotation: ph.r - 9, scale: 1.06 }, { opacity: 1, y: 0, rotation: ph.r, scale: 1, duration: 1.3 * T(), ease: 'back.out(1.3)' }, at);
      tl.fromTo($('.pin', card), { scale: 0, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.3 * T(), ease: 'back.out(3)' }, at + 0.9 * T());
    });
    tl.fromTo($('.end', section), { opacity: 0 }, { opacity: 1, duration: 1 * T() }, (1.2 + STORY.photos.length * 1.4 + 0.8) * T());
    return tl;
  }

  const ANIMS = { qte, grave, older, remnants, you, breakthrough: breakWords };

  return {
    init({ getTempo }) {
      T = getTempo ?? T;
      const nums = { builds: '02', qte: '03', grave: '04', older: '05', breakthrough: '05', sun: '06', remnants: '07', you: '08' };
      for (const [id, key] of Object.entries({ builds: 'builds', qte: 'qte', grave: 'grave', older: 'older', sun: 'sun', remnants: 'remnants', you: 'you' })) {
        fill(id, { ...STORY[key], num: nums[id] });
      }
      // start hidden
      document.querySelectorAll('.screen .lines p').forEach((p) => gsap.set(p, { opacity: 1 }));
      document.querySelectorAll('.screen:not(#builds):not(#breakthrough), #sun').forEach((s) => {
        s.querySelectorAll('.lines p').forEach((p) => (p.__split = SplitText.create(p, { type: 'lines', linesClass: 'line', mask: 'lines' })));
        textReset(s);
      });
    },
    enter(id) {
      const section = document.getElementById(id);
      const anim = ANIMS[id];
      if (!anim) return;
      timelines[id]?.kill();
      timelines[id] = anim(section);
    },
    leave(id) {
      // leaving: stop the animation (it replays when you come back)
      timelines[id]?.kill();
      delete timelines[id];
      if (id === 'older') olderEyesStop();
      const section = document.getElementById(id);
      if (section && id !== 'builds' && id !== 'breakthrough') textReset(section);
    },
    brokeThrough: (opts) => brokeThrough(document.getElementById('breakthrough'), opts),
    hideSun,
    remnantsPrompt,
    remnantsEnd,
    resetBreak() {
      const s = document.getElementById('breakthrough');
      gsap.set($('.light', s), { opacity: 0 });
      gsap.set($('.break-words', s), { opacity: 1 });
    },
    // the chapter's label for the builds chapter (its lines are handled by EyesScene)
    labelIn(id) {
      const label = $('.label', document.getElementById(id));
      gsap.to(label, { duration: 0.6 * T(), scrambleText: { text: label.dataset.text, chars: '░▒▓/\\|_-=+*#', speed: 0.6 }, ease: 'none' });
    },
  };
})();
