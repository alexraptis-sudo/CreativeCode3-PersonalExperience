// 04 · SCROLLTRIGGER STORY
// The scroll backbone your teacher asked for: a short overthinking story
// told only by scrolling. Each part shows a different ScrollTrigger technique:
//   intro    → toggleActions (plays once when it enters)
//   message  → pin + scrubbed timeline (scroll = playhead)
//   spiral   → pin + scrub, many elements with stagger (one thought becomes twenty)
//   3 a.m.   → pin + scrub + onUpdate driving non-CSS values (clock, time label)
//   breathe  → toggleActions + background colour back to calm
//
// What to test: does the pacing feel right? (pin lengths are the `end` values)
// Is scrub smoothing (S) nicer on or off? Where does it feel too long / too short?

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


gsap.registerPlugin(ScrollTrigger);

const THOUGHTS = [
  'they’re mad at me', 'what did I say', 'I should have replied', 'it’s about last week',
  'what if they know', 'I always do this', 'why tomorrow?', 'it sounded serious',
  'maybe I overreacted', 'I ruined it', 'they’ve been distant', 'what if it’s bad news',
  'should I ask now?', 'no, that’s weird', 'I’m too much', 'they hate me',
  'what if', 'what if', 'what if', 'why', 'why', 'it’s my fault', 'I knew it', 'again',
];

// Colours the background moves through
const BG = { calm: '#1a1a20', uneasy: '#16141c', dark: '#08080b', night: '#030305', after: '#1d2b2a' };

const settings = {
  markers: false,
  smooth: true, // scrub: 1 (smoothed) vs scrub: true (direct)
};

// stats for the panel
const stats = { section: '–', sectionProgress: 0, pinned: false };
let ctx; // gsap.context: lets us kill and rebuild everything when settings change

// ---------- build all scroll animations ----------

function build() {
  ctx?.revert();
  ctx = gsap.context(() => {
    const scrub = settings.smooth ? 1 : true;
    const markers = settings.markers;

    // overall progress bar
    gsap.to('#progress-fill', {
      scaleX: 1,
      ease: 'none',
      scrollTrigger: { trigger: document.body, start: 'top top', end: 'bottom bottom', scrub: 0.3 },
    });

    // INTRO: plays once when it enters (toggleActions)
    gsap.from('#intro .big', {
      y: 40,
      opacity: 0,
      duration: 1.2,
      ease: 'power3.out',
      scrollTrigger: { trigger: '#intro', start: 'top 80%', toggleActions: 'play none none reverse', markers },
    });
    gsap.to('#intro .hint', { y: 8, repeat: -1, yoyo: true, duration: 0.8, ease: 'sine.inOut' });

    // MESSAGE: pinned, scrubbed timeline
    const msg = gsap.timeline({
      scrollTrigger: {
        trigger: '#message',
        start: 'top top',
        end: '+=150%',
        pin: true,
        scrub,
        markers,
        onUpdate: (self) => track('message (pinned)', self),
        onToggle: (self) => setPinned('message (pinned)', self),
      },
    });
    msg
      .from('.phone', { y: 60, opacity: 0, duration: 1 })
      .from('.bubble', { scale: 0.6, opacity: 0, transformOrigin: 'left bottom', duration: 1 })
      .from('.seen', { opacity: 0, duration: 0.6 }, '+=0.5')
      .from('.typing', { opacity: 0, scale: 0.8, transformOrigin: 'right bottom', duration: 0.6 })
      .to('.typing span', { y: -4, stagger: 0.15, duration: 0.3, yoyo: true, repeat: 3 })
      .to('.typing', { opacity: 0, duration: 0.4 })
      .from('.typing-stopped', { opacity: 0, duration: 0.4 }, '<')
      .to('#bg', { backgroundColor: BG.uneasy, duration: 1 }, '<')
      .from('#message-caption', { opacity: 0, y: 20, duration: 1 });

    // SPIRAL: one thought multiplies (pinned, many elements)
    const stage = document.querySelector('.spiral-stage');
    stage.querySelectorAll('.thought').forEach((el) => el.remove());
    const thoughts = THOUGHTS.map((text, i) => {
      const el = document.createElement('div');
      el.className = 'thought';
      el.textContent = text;
      stage.append(el);
      // deterministic "random" positions so it looks the same every time
      const a = i * 2.39996; // golden angle spiral
      const r = 0.18 + (i / THOUGHTS.length) * 0.32;
      return { el, x: Math.cos(a) * r * 100, y: Math.sin(a) * r * 100 * 0.8, rot: ((i * 37) % 30) - 15 };
    });
    // hidden until the spiral section reaches them (otherwise they peek in from below)
    gsap.set(thoughts.map((t) => t.el), { opacity: 0, scale: 0.3 });

    const spiral = gsap.timeline({
      scrollTrigger: {
        trigger: '#spiral',
        start: 'top top',
        end: '+=220%',
        pin: true,
        scrub,
        markers,
        onUpdate: (self) => track('spiral (pinned)', self),
        onToggle: (self) => setPinned('spiral (pinned)', self),
      },
    });
    spiral
      .from('.seed', { scale: 0.5, opacity: 0, duration: 0.6 })
      .fromTo(
        thoughts.map((t) => t.el),
        { opacity: 0, scale: 0.3, x: 0, y: 0, rotation: 0 },
        {
          opacity: (i) => 0.35 + ((i * 13) % 10) / 15,
          scale: (i) => 0.8 + ((i * 7) % 10) / 12,
          x: (i) => `${thoughts[i].x}vw`,
          y: (i) => `${thoughts[i].y}vh`,
          rotation: (i) => thoughts[i].rot,
          stagger: { each: 0.08, from: 'start' },
          duration: 1.2,
          ease: 'power2.out',
        }
      )
      .to('.seed', { scale: 1.6, color: '#ff2a1f', duration: 1.5 }, '<')
      .to('#bg', { backgroundColor: BG.dark, duration: 1.5 }, '<')
      .from('#spiral-caption', { opacity: 0, y: 20, duration: 0.6 }, '-=0.6')
      // everything crowds in and blurs at the end
      .to(thoughts.map((t) => t.el), {
        x: (i) => `${thoughts[i].x * 0.55}vw`,
        y: (i) => `${thoughts[i].y * 0.55}vh`,
        filter: 'blur(3px)',
        duration: 1,
        stagger: 0.02,
      })
      .to('.seed', { filter: 'blur(4px)', opacity: 0.5, duration: 1 }, '<');

    // 3 A.M.: pinned, onUpdate drives the clock + time text
    const ticks = document.querySelector('.clock .ticks');
    if (!ticks.childElementCount) {
      for (let i = 0; i < 12; i++) {
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        const a = (i / 12) * Math.PI * 2;
        line.setAttribute('x1', Math.sin(a) * 88);
        line.setAttribute('y1', -Math.cos(a) * 88);
        line.setAttribute('x2', Math.sin(a) * 96);
        line.setAttribute('y2', -Math.cos(a) * 96);
        ticks.append(line);
      }
    }
    const clock = { minutes: 23 * 60 }; // 23:00 → 03:12
    const END_MIN = 27 * 60 + 12;
    const timeEl = document.getElementById('time');
    const hour = document.querySelector('.clock .hour');
    const minute = document.querySelector('.clock .minute');
    const drawClock = () => {
      const m = clock.minutes;
      gsap.set(minute, { rotation: (m % 60) * 6, svgOrigin: '0 0' });
      gsap.set(hour, { rotation: ((m / 60) % 12) * 30, svgOrigin: '0 0' });
      const hh = Math.floor(m / 60) % 24;
      const mm = Math.floor(m % 60);
      timeEl.textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    };
    drawClock();

    const night = gsap.timeline({
      scrollTrigger: {
        trigger: '#night',
        start: 'top top',
        end: '+=170%',
        pin: true,
        scrub,
        markers,
        onUpdate: (self) => track('3 a.m. (pinned)', self),
        onToggle: (self) => setPinned('3 a.m. (pinned)', self),
      },
    });
    night
      .from('.clock', { opacity: 0, scale: 0.9, duration: 0.4 })
      .to(clock, { minutes: END_MIN, duration: 3, ease: 'power1.in', onUpdate: drawClock }, '<')
      .to('#bg', { backgroundColor: BG.night, duration: 3 }, '<')
      .to('.time', { color: '#ff2a1f', duration: 0.5 }, '-=0.6')
      .from('#night-caption', { opacity: 0, duration: 0.5 }, '-=1');

    // BREATHE: calm again
    gsap.timeline({
      scrollTrigger: {
        trigger: '#breathe',
        start: 'top 70%',
        toggleActions: 'play none none reverse',
        markers,
      },
    })
      .to('#bg', { backgroundColor: BG.after, duration: 2, ease: 'sine.inOut' })
      .from('#breathe-title', { opacity: 0, scale: 0.92, filter: 'blur(8px)', duration: 2, ease: 'sine.out' }, '<')
      .from('#breathe-sub', { opacity: 0, y: 10, duration: 1.2 }, '-=0.8');

    // track which section is active. Created last on purpose: ScrollTrigger calculates
    // positions in creation order, so these need to come after the pins (which add scroll space)
    // (pinned sections report themselves through setPinned)
    document.querySelectorAll('.panel:not(#message):not(#spiral):not(#night)').forEach((panel) => {
      ScrollTrigger.create({
        trigger: panel,
        start: 'top center',
        end: 'bottom center',
        onToggle: (self) => {
          if (self.isActive) stats.section = panel.dataset.name;
        },
      });
    });
  });
  ScrollTrigger.refresh();
}

function track(name, self) {
  stats.sectionProgress = self.progress;
}

function setPinned(name, self) {
  stats.pinned = self.isActive;
  if (self.isActive) stats.section = name;
}

// ---------- keys ----------

window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if (key === 'm') {
    settings.markers = !settings.markers;
    rebuildKeepingScroll();
  }
  if (key === 's') {
    settings.smooth = !settings.smooth;
    rebuildKeepingScroll();
  }
  if (key === 'r') window.scrollTo({ top: 0, behavior: 'smooth' });
});

function rebuildKeepingScroll() {
  const y = window.scrollY;
  build();
  window.scrollTo(0, y);
}

// ---------- panel ----------

const hud = createHud(
  document.getElementById('hud'),
  '04 · ScrollTrigger',
  `scroll to play the story<br>
   <kbd>M</kbd> markers <kbd>S</kbd> scrub smoothing <kbd>R</kbd> back to top<br>
   <kbd>Tab</kbd> hide`
);
const fps = new Fps();

gsap.ticker.add(() => {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const all = ScrollTrigger.getAll();
  const progressTrigger = all[0];
  hud.set('page progress', `${Math.round((window.scrollY / Math.max(1, max)) * 100)}%`);
  hud.set('scroll', `${Math.round(window.scrollY)} / ${Math.round(max)} px`);
  hud.set('section', stats.section);
  hud.set('section progress', `${Math.round(stats.sectionProgress * 100)}%`);
  hud.set('pinned', stats.pinned ? 'yes' : 'no');
  hud.set('velocity', `${Math.round(progressTrigger?.getVelocity?.() ?? 0)} px/s`);
  hud.set('direction', progressTrigger?.direction === -1 ? 'up' : 'down');
  hud.set('scroll triggers', all.length);
  hud.set('scrub', settings.smooth ? 'smoothed (1s)' : 'direct');
  hud.set('markers', settings.markers ? 'on' : 'off');
  hud.set('fps', fps.tick());
});

build();
