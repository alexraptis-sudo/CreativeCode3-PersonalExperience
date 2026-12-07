// Ties it together: the fold, the camera + both models (loaded while you're on the fold),
// which scene runs where, space to go to the next chapter, and the tempo.
//
// Keys:  space = next chapter   shift + space = previous
//        T = tempo (video / presentation)   C = "I'm looking at the screen" (eye tracking)
//        H = hide the small hints

gsap.registerPlugin(ScrollTrigger, ScrollToPlugin, SplitText, ScrambleTextPlugin);

const errors = errorCatcher();
const video = document.getElementById('video');

// ---------- tempo: 1 = timed for the 60 s video, 1.6 = slower, for presenting live ----------
const TEMPOS = { video: 1, presentation: 1.6 };
let tempoName = new URLSearchParams(location.search).get('tempo') === 'presentation' ? 'presentation' : 'video';
const tempo = () => TEMPOS[tempoName];
function showMode(text) {
  const el = document.getElementById('mode');
  el.textContent = text;
  gsap.fromTo(el, { opacity: 0.9 }, { opacity: 0, duration: 0.6, delay: 1.6 });
}

// ---------- input: camera + models, or mouse ----------
const input = {
  kind: 'mouse', // 'camera' | 'mouse'
  face: null, // faceMesh model
  hand: null, // handPose model
  running: null, // which model is detecting right now
  handLoading: null, // promise while handPose is still loading
  handFailed: false, // handPose didn't load at all
  wanted: null, // the model the current chapter asked for (so a late model starts in the right place)
};

function notice(message, actionLabel, onAction) {
  const el = document.getElementById('notice');
  el.innerHTML = `<span>${message}</span>`;
  if (actionLabel) {
    const b = document.createElement('button');
    b.textContent = actionLabel;
    b.addEventListener('click', () => {
      el.classList.remove('show');
      onAction();
    });
    el.append(b);
  }
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 9000);
}

function useMouse(reason) {
  input.kind = 'mouse';
  stopModels();
  EyesScene.setInput('mouse');
  BreakScene.setInput('mouse');
  MirrorScene.setInput('mouse');
  if (reason) notice(`${reason} Continuing with the mouse.`);
}

const status = (t) => (document.getElementById('status').textContent = t);

// once you've chosen, the buttons go (they don't come back if you scroll up to the fold)
function hideButtons() {
  const b = document.querySelector('.buttons');
  if (b.classList.contains('chosen')) return false;
  b.classList.add('chosen');
  document.getElementById('start-camera').disabled = true;
  document.getElementById('start-mouse').disabled = true;
  return true;
}

async function startWithCamera() {
  if (!hideButtons()) return;
  try {
    status('starting camera…');
    await startCamera(video, { onEnded: (err) => useMouse(err.message) });
    input.kind = 'camera';
    EyesScene.setInput('face');
    BreakScene.setInput('hand');
    MirrorScene.setInput('face');
    // faceMesh first, and warm it up (its first detection is the slow one: the graphics card
    // gets ready), so that doesn't happen during the scroll into 02
    status('loading the eye tracking…');
    const { model } = await loadFaceMesh();
    input.face = model;
    status('getting ready…');
    await warmUp(model);
    status('');
    // handPose loads later, once the scroll into 02 is done, so the two don't compete
    // (if a hand chapter comes before it's ready, it waits for it)
    input.handLoading = new Promise((resolve) => {
      gsap.delayedCall(3, () =>
        loadHandPose()
          .then(({ model }) => (input.hand = model))
          .catch((err) => {
            input.handFailed = true;
            notice(`Hand tracking didn't load (${err.message}). The hand parts use the mouse.`);
          })
          .finally(resolve)
      );
    });
    begin();
  } catch (err) {
    status('');
    useMouse(err.code ? cameraMessage(err) : err.message);
    begin();
  }
}

// only one model detects at a time. Faces always go to EyesScene (it knows whether you're
// looking); hands go to the break-through, or to the mirror in 07.
function runModel(which, handHandler = BreakScene.onHands) {
  const key = which === 'face' ? 'face' : `hand:${handHandler === MirrorScene.onHands ? 'mirror' : 'break'}`;
  if (input.kind !== 'camera' || input.running === key) return;
  stopModels();
  input.wanted = key;
  const model = which === 'face' ? input.face : input.hand;
  if (!model && which === 'hand' && !input.handFailed && input.handLoading) {
    // still loading: wait for it instead of giving up, then start it if we still need it
    const el = document.getElementById('notice');
    el.innerHTML = '<span>Loading the hand tracking… one moment.</span>';
    el.classList.add('show');
    input.handLoading.then(() => {
      el.classList.remove('show');
      // (if it failed meanwhile, this falls back to the mouse for that scene)
      if (input.wanted === key) runModel(which, handHandler);
    });
    return;
  }
  if (!model) {
    // that model isn't there (didn't load): that scene falls back to the mouse
    if (which === 'face') EyesScene.setInput('mouse');
    else if (handHandler === MirrorScene.onHands) MirrorScene.setHandInput('mouse');
    else BreakScene.setInput('mouse');
    return;
  }
  model.detectStart(video, safeCallback(which === 'face' ? EyesScene.onFaces : handHandler, errors, key));
  input.running = key;
}
function stopModels() {
  input.wanted = null;
  input.face?.detectStop?.();
  input.hand?.detectStop?.();
  input.running = null;
}

// ---------- the story ----------
const sections = [...document.querySelectorAll('.screen')];
let current = 0;

// one detection on the camera image before the story starts (with a time limit)
function warmUp(model) {
  return Promise.race([
    new Promise((resolve) => {
      try {
        model.detect(video, () => resolve());
      } catch {
        resolve();
      }
    }),
    new Promise((resolve) => setTimeout(resolve, 4000)),
  ]);
}

function begin() {
  document.body.dataset.phase = 'story';
  FoldScene.stop(); // stop drawing the noise right away: the scroll gets the whole frame
  goTo(1);
}

// models start detecting only once a scroll has finished, so scrolling stays smooth
let scrolling = false;
let afterScroll = [];
function whenSettled(fn) {
  if (scrolling) afterScroll.push(fn);
  else fn();
}
function goTo(i) {
  i = Math.max(0, Math.min(sections.length - 1, i));
  scrolling = true;
  gsap.to(window, {
    scrollTo: { y: sections[i], autoKill: false },
    duration: 1.5 * tempo(),
    ease: 'power2.inOut',
    overwrite: true,
    onComplete: () => {
      scrolling = false;
      const fns = afterScroll;
      afterScroll = [];
      fns.forEach((fn) => fn());
    },
  });
}

// what happens when a chapter comes into view / leaves
function enter(id) {
  current = sections.findIndex((s) => s.dataset.id === id);
  if (id === 'fold') FoldScene.start();
  if (id === 'builds') {
    Chapters.labelIn('builds');
    document.getElementById('eyes-canvas').classList.add('on');
    whenSettled(() => current === sections.findIndex((x) => x.dataset.id === 'builds') && runModel('face'));
    EyesScene.start();
  }
  if (id === 'breakthrough') {
    BreakScene.start();
    if (BreakScene.broken) {
      // coming back to it: you already broke through, so the sun is already there
      Chapters.brokeThrough({ instant: true });
      return;
    }
    whenSettled(() => current === sections.findIndex((x) => x.dataset.id === 'breakthrough') && runModel('hand'));
  }
  if (id === 'remnants') {
    document.getElementById('mirror-canvas').classList.add('on');
    // look into the mirror first (faceMesh); handPose takes over when it's time to touch it
    MirrorScene.start();
    // faceMesh finds your face first; handPose takes over for the rub
    whenSettled(() => {
      if (current !== sections.findIndex((x) => x.dataset.id === 'remnants')) return;
      if (MirrorScene.phase === 'fog') runModel('face');
      else if (MirrorScene.phase === 'rub') runModel('hand', MirrorScene.onHands);
    });
  }
  Chapters.enter(id);
}
function leave(id) {
  if (id === 'fold') FoldScene.stop();
  if (id === 'builds') {
    document.getElementById('eyes-canvas').classList.remove('on');
    EyesScene.stop();
    if (input.running === 'face') stopModels();
  }
  if (id === 'breakthrough') {
    BreakScene.stop();
    if (input.running?.startsWith('hand')) stopModels();
    Chapters.hideSun();
  }
  if (id === 'remnants') {
    document.getElementById('mirror-canvas').classList.remove('on');
    MirrorScene.stop();
    stopModels();
  }
  Chapters.leave(id);
}


// ---------- keys ----------
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === ' ') {
    e.preventDefault();
    if (document.body.dataset.phase === 'fold') return startWithCamera();
    if (current === 0 && !document.querySelector('.buttons.chosen')) return;
    goTo(current + (e.shiftKey ? -1 : 1));
  }
  const key = e.key.toLowerCase();
  if (key === 't') {
    tempoName = tempoName === 'video' ? 'presentation' : 'video';
    showMode(`tempo: ${tempoName}`);
  }
  if (key === 'c') {
    EyesScene.calibrate();
    showMode('eye tracking: this is "looking at the screen"');
  }
  if (key === 'h') document.getElementById('space-hint').classList.toggle('on');
});

// always start at the top when the page is (re)loaded
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

// ---------- desktop only ----------
// on a phone / small screen the CSS shows a message instead; don't start the camera or the scenes there
const desktopOnly = getComputedStyle(document.getElementById('desktop-only')).display !== 'none';

// ---------- start ----------
document.getElementById('title').textContent = STORY.title;
document.getElementById('intro').textContent = STORY.intro;
document.getElementById('start-camera').addEventListener('click', startWithCamera);
document.getElementById('start-mouse').addEventListener('click', () => {
  if (!hideButtons()) return;
  useMouse();
  begin();
});
document.getElementById('space-hint').classList.add('on');

// nothing else runs on a phone
if (!desktopOnly) {
  FoldScene.init(document.getElementById('fold-canvas'));
  EyesScene.init({ canvas: document.getElementById('eyes-canvas'), lines: document.getElementById('builds-lines'), story: STORY.builds.lines, getTempo: tempo });
  BreakScene.init({
    canvas: document.getElementById('break-canvas'),
    cue: document.getElementById('break-cue'),
    video,
    getTempo: tempo,
    onBreak: () => Chapters.brokeThrough(),
  });
  MirrorScene.init({
    canvas: document.getElementById('mirror-canvas'),
    text: document.querySelector('#remnants .text'),
    video,
    getTempo: tempo,
    wantHands: () => runModel('hand', MirrorScene.onHands),
    prompt: () => Chapters.remnantsPrompt(),
    cleared: (after) => Chapters.remnantsEnd(after),
  });
  Chapters.init({ getTempo: tempo });
  window.scrollTo(0, 0);
  // created last, so every scene is set up before its chapter can come into view
  sections.forEach((section) => {
    ScrollTrigger.create({
      trigger: section,
      start: 'top 55%',
      end: 'bottom 45%',
      onToggle: (self) => (self.isActive ? enter(section.dataset.id) : leave(section.dataset.id)),
    });
  });
  if (tempoName === 'presentation') showMode('tempo: presentation');
}
