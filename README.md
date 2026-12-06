# Overthinking · Experiments & Research (Milestone 2)

One folder per experiment. Every folder works on its own: no build step, no npm, no shared code.
Each one is just `index.html` + `style.css` + `script.js`. GSAP and ml5 are loaded from a CDN.

## Run it

- **VS Code:** right-click a demo's `index.html` → *Open with Live Server* (Live Server extension).
- **Or** double-click `index.html` to open it in Chrome.

The camera only works on `localhost` or `https://`. Live Server is `localhost`, so that always works.
Double-clicking works in Chrome; Safari may block the camera there.
An internet connection is needed (GSAP, ml5 and the ml5 models come from a CDN).

## Structure

```
index.html                home page linking to every experiment
experiments/
  01-dither/              webcam → pixel grid (3 styles)
  02-hands-push/          handPose vs bodyPose vs mouse
  03-head-fog/            brush fog away from your head (bodyPose)
  04-scroll-story/        ScrollTrigger scroll story
  05-split-scramble/      SplitText + ScrambleText
  06-morph-draw/          MorphSVG + DrawSVG
  07-mapping/             ML signals → GSAP timelines
  08-limitations/         live checks + limitations overview
  09-break-out/           push through a net of dots (handPose, depth) + tweak panel; v2/ = bodyPose version
  extra-breath-model/     self-trained NeuralNetwork (not trained yet, hidden on the home page)
app/                      final application skeleton (state handling)
```

Inside every experiment folder:

```
index.html   the page + CDN script tags (GSAP, plugins, ml5 where needed)
style.css    base styles + this demo's own styles
script.js    helpers at the top (camera, info panel, bodyPose where needed), then the demo itself
```

**Adding an experiment:** copy a folder, rename it, and link it from the home page `index.html`.

## 01 · Dither

| Key | |
|---|---|
| mouse left → right | fine → chunky |
| `1` `2` `3` | squares / dot grid / mixed blocks |
| `P` `D` `I` | palette / dithering on-off / invert |
| `F` | freeze the frame (play with resolution on a still) |
| `C` | retry camera |
| `Tab` | hide the panel |

Without a camera it falls back to moving generated shapes.

**Notes to make:** which style feels like overthinking? At what cell size does a face stop
being readable? (That's your "unclear → clear" range for the breath mapping later.)

## 02 · Hands push

| Key | |
|---|---|
| `H` `B` `M` | handPose / bodyPose / mouse |
| `V` | camera preview on/off |

The panel shows load time, detections per second and confidence for each model.

**Notes to make:** which model feels more physical? Which keeps tracking when your hands
move fast or leave the frame? What happens in low light?

## 03 · Head fog

| Key | |
|---|---|
| `B` `M` | bodyPose / mouse |
| `V` | background: dim camera / dithered / off |
| `K` | skeleton + debug circles |
| `[` `]` | how fast the fog returns |
| `R` | bring all the fog back |

Fog follows your head (nose, eyes, ears). Your wrists push it away; faster brushing pushes harder.
The **clarity** value (share of fog cleared) is the ML signal to map to animation later.
Above 80% for a second, a "your head is clear" message appears.

**Notes to make:** does brushing feel natural? What fog return speed feels like thoughts coming back
without being frustrating? What happens when your hands cover your face (watch the **head** row:
it switches to *held* and keeps the last position)?

## Extra · Breath model (`extra-breath-model/`)

1. **Record:** press `G` and follow the circle (arms up while it grows, down while it shrinks).
   It labels the samples for you. Or hold `1` inhale, `2` exhale, `3` rest yourself.
   Aim for 30+ samples per label. Record from a few distances and positions.
2. **Train:** `T`. The loss chart (bottom left) should go down.
3. **Test:** do the gesture, watch the prediction bars and the circle.
4. **Keep it:** `S` downloads `model.json`, `model.weights.bin` and `model_meta.json`.
   Put them in the `model/` folder inside `extra-breath-model/` and the page loads the model automatically.
   `D` / `U` download and upload the raw samples, so you can add more and retrain later.

The 12 inputs are elbow and wrist positions relative to the shoulders (so it works wherever you stand)
plus wrist movement over the last 250 ms (halfway up looks the same going in and going out, so
direction matters). Mouse mode (`M`) simulates the breath value with mouse height.

## 04 · ScrollTrigger story

A short overthinking story told only by scrolling. Each part uses a different technique:
intro (`toggleActions`), message and spiral (`pin` + `scrub` timelines), 3 a.m. (`onUpdate` driving
the clock and time text), breathe (background back to calm).

| Key | |
|---|---|
| `M` | ScrollTrigger markers (start/end lines) |
| `S` | scrub smoothed (1s) vs direct |
| `R` | back to top |

**Notes to make:** is the pacing right? Pin length = the `end: '+=150%'` values in `main.js`.

## 05 · SplitText + ScrambleText

| Key | |
|---|---|
| `1` `2` `3` `0` | spiral / pile up / fog / settle |
| `A` | auto-cycle the effects |
| `Enter` / click | scramble the next assumption into reality (`Space` = all) |

**Notes to make:** which effect fits which chapter? Should reality reveal letter by letter or word by word?

## 06 · MorphSVG + DrawSVG

| Key | |
|---|---|
| mouse / `←` `→` | distance: far (rough, dark) → close (soft, warm) |
| `P` | auto approach |
| `T` | morph type: linear / rotational |
| `Space` | pause breathing guide |
| `B` | pattern: 4-2-6 or box breathing |
| `[` `]` | breathing speed |

The figure shapes are generated in code (`roughShape()` and `SOFT`), so they're easy to replace
with your own SVG paths from Figma or Illustrator.

## 07 · Mapping: ML → animation

bodyPose → three signals → three GSAP timelines (the signal sets the timeline's progress):

| Signal | Computed from | Drives |
|---|---|---|
| closeness | shoulder width ÷ video width (leaning in) | MorphSVG: rough dark figure → soft warm figure |
| openness | distance between wrists ÷ shoulder width | SplitText: foggy, scattered thought → clear sentence |
| breath | wrist height above/below shoulders | DrawSVG: breathing ring fills |

Pipeline for every signal: raw → normalise with a range (0–1) → clamp → smooth → `quickTo(timeline, 'progress')`.
The meters show both: white line = raw, bar = smoothed. The breath signal can later be replaced by the
breath model from 04 without touching the animations.

| Key | |
|---|---|
| `B` `M` | bodyPose / mouse (x = closeness, y = openness, hold `Space` = breath) |
| `C` `N` | calibrate closeness: your normal distance / leaning in |
| `0` | reset calibration |
| `[` `]` | smoothing |

## 08 · Technical limitations

Live checks on the device (secure context, camera, permission, ml5, WebGPU/WebGL, cores, memory,
screen, pointer, reduced motion, frame rate) with buttons to test the camera and bodyPose for real,
plus a table of every limitation found: how it's detected, the mitigation, and which demo shows it.

## 09 · Break out (v3: handPose, push toward the camera)

You're inside a net of dots: your thoughts. **Use Chrome**: in Firefox-based browsers (Firefox, Zen) handPose only gets ~3 results/s.
Your hands show up in it as hand shapes with a wrist (handPose,
`lite` model, 640×480 camera). Push them **toward the camera** to break out.

Depth = how big your palm looks (knuckle to knuckle, wrist to middle knuckle) compared to its size
when you first held it still. That's ×1.00.

| Phase | Depth (default) | What happens |
|---|---|---|
| hold still | first ~0.8 s | a ring fills around your palm while your resting size is measured |
| approach | ×1.00 → ×1.10 | the hand shapes get bigger and brighter |
| resisting | ×1.10 → ×1.25 | the net stretches but only gives slowly. Push slowly and it bends with you; too fast and it stiffens and pushes your hand back; stop and it slowly pushes you back out |
| about to tear | from ×1.25 | the net is stretched to its limit. Its colour has been warming smoothly from the dot colour toward red since ×1.03 (your palm size), spreading out from your hands; holding it at the limit adds the last bit of red |
| tear | 3 s in the red | the whole net tears open at once (GSAP timeline): you break out. Easing off builds it back down |

The net never breaks bit by bit and there is no "too close" stop: it just can't stretch further
than its limit, however close your hands get.

A hand that drops out of tracking is kept for 0.5 s, so a flicker doesn't reset anything.
After 2 s without it, the resting size is measured again.

| Key | |
|---|---|
| `H` `M` | handPose / mouse (move = hand, scroll down or hold `↑` = push, `Shift`+`↑` = too fast, `↓` = back off) |
| `R` | reset the field |
| `P` | tweak panel on/off (model lite/full is in there too) |
| `K` | debug: real hand skeleton + depth gauge (white = your hand, red = the net) |
| `V` | camera preview |

The previous version (bodyPose, wrists, sideways net) is kept in `09-break-out/v2/` for comparison.

**Tweaking:** every slider in the panel changes the demo live and is remembered in your browser.
"copy settings" copies them to the clipboard: paste them over `DEFAULTS` at the top of the demo code
in `script.js` to make them permanent. "defaults" goes back to the values in the code.

## 10 · Noise pattern (`experiments/10-crowd/`)

For the fold / start of the experience: a slow, abstract halftone noise in the site palette. Black
dots as the main colour, grey as the secondary, red as a sparse accent. No figures are drawn: the
noise is just stretched a little vertically, so now and then a shape reads like a person by accident.
The middle stays calmer so a title can sit on top, and the cursor gently pushes the pattern aside.
Light or dark. No camera, no ml5.

**How it works:** domain-warped noise (noise sampled through another noise, so it flows and curls)
gives a field on a coarse grid. Dots are drawn where the field beats a Bayer threshold: bigger and
black where it's dense, small and grey where it's thin. A second, sparse noise decides where red shows
up; mid-tones get diagonal hatching.

**Kept light:** the noise is computed on a coarse grid and only every other frame, the field on
screen eases toward it, and the dot pattern itself is fixed, so it moves smoothly instead of
flickering. All dots go out in 4 fills (one per colour). About 3 ms per frame in testing.

| Key | |
|---|---|
| `L` | light / dark |
| `R` | new pattern |
| `P` | tweak panel (dot spacing, red accent, hatching, scale, vertical stretch, density, curl, speed, calm middle, cursor push, fade-in) |

## 11 · It builds slow (`experiments/11-builds-slow/`)

For chapter 02. The story appears line by line while you look at the screen. On two lines (marked
`trigger` in `LINES`: "For me, it crept in…" and "My style, my hobbies…") the story waits and ASCII
eyes gather around the text: slowly at first, then faster. They watch the text (some watch your
cursor). After a moment of reading, that line scrambles into a **red prompt** picked at random from
`PROMPT_POOL` ("are they looking?", "check if they're looking", "are they watching?", "someone behind
you is watching", "who's looking at me", "look back at them", "look away"), and every time more eyes
arrive (`PROMPT_STEPS`: 6, 10, 14, 18 eyes) it scrambles into another random one. With lots of eyes
(`FINAL_AT`, 24) it spells it out: **LOOK AWAY LOOK AWAY LOOK AWAY**. As soon as you look away to check
(however briefly), it all resets: the eyes close and disappear and the line goes back to the story.
When you look back, the next line appears. The other lines just flow.

Each eye is a small 19×7 grid of characters shaded like a drawn eye (lid lines, a dense iris of
heavy characters, a dark pupil, a sparse white, a faint halo of dots), drawn as a few strings per
eye to keep it light. About 40% have a red iris.

**Eye tracking with faceMesh** (with `refineLandmarks`, which adds the irises):
- **gaze:** where each iris sits between the corners of its eye (0 = centre), both eyes averaged
- **head turn:** where the nose sits between the two sides of the face
- **eyes open:** lid distance compared to eye width
- You count as *looking* when a face is found, your eyes are open and both gaze and head turn are
  within their limits, compared to your own "looking at the screen" (press `C` while looking at the
  middle of the screen; it's remembered). Looking away has to last `away after` seconds to count.

**Mouse fallback:** moving the mouse counts as looking; leave it still to "look away".

| Key | |
|---|---|
| `F` `M` | faceMesh / mouse |
| `C` | calibrate: look at the middle of the screen and press |
| `R` | start over |
| `P` | tweak panel (first eye after, eyes per second and how fast it speeds up, max eyes, story speed, how long a new line stays readable, eye size, fade / close times, red irises, away delay, gaze and head-turn limits, mouse idle time, look) |
| `V` | small camera view with the eye points; the bar under it is green while you count as looking |

## App skeleton (`app/`)

The structure of the final application, with state handling already working:

```
app/
  index.html     screens: intro, starting, error + chapters container
  style.css
  content.js     THE SCRIPT: sections of text + placeholder boxes. Edit this to change the page.
  script.js      everything else, in sections:
                   helpers (camera, bodyPose) · state (ONE store for everything) ·
                   input (camera + bodyPose, mouse fallback) · rendering · main (flow + loop)
```

Flow: `intro → starting (camera, model) → experience → end`, with `error` (retry / continue without camera)
and a camera that drops mid-way switching to mouse with a notice.

The page is the full script. Outlined boxes show where things go: amber = a scroll animation
(marked "pinned" when it pins), teal = an interaction. Each section has its own layout in `content.js`
(`column`, `split` or `split3`, and a `side` per block); boxes in a side column stay in view while the
text next to them scrolls. Interactions are only marked for now and show the live input signal;
in the final version the story continues once each one is done.
Press `D` to see the live state.
Type `__store.get()` in the console to see the state.

Next step: replace each box with the real animation from the demos (03–07).

## Final site (`site/`)

The finished story, built to fit a single 60-second, unedited recording. The demos and app skeletons stay as they were.

Flow: noise fold (demo 10, darker) → 02 it builds slow (demo 11, faceMesh) → 03 quick time events → 04 a social grave → 05 getting older → break-through (demo 09, handPose) → 06 seeing the sun → 07 remnants → 08 you can be you.

- Nothing moves on by itself: **space** goes to the next chapter, **shift + space** goes back. On the fold, space starts with the camera.
- **T** switches tempo: `video` (fast, for the 60 s recording) or `presentation` (×1.6 slower, for the live talk). Or open with `?tempo=presentation`.
- **C** recalibrates the eye tracking, **H** hides the space hint.
- The camera and both models load while you're on the fold; only one model runs at a time (faceMesh in 02, handPose at the break-through).
- No camera, denied, or a model fails → a short notice and everything works with the mouse (moving = looking in 02, hold the button to push at the break-through).

Files: `js/content.js` (all the text, edit words here), `core.js` (camera, models, errors), `fold.js`, `eyes.js`, `breakout.js`, `chapters.js` (the short animations), `main.js` (navigation, tempo, model switching).

## App skeleton v2 (`app-v2/`)

The site in the ASCII / noise direction, built **interaction first**: every chapter is one scene you
*do* something in, with a line or two of text around it (about 250 words in total). Nothing is
gated; every scene can be scrolled past. `app/` stays as it was.

- `content.js`: the short text and the data for each scene. Edit the words here.
- `content-long.js`: the full story text from before (not loaded, kept for reference).
- `fog.js`: the ASCII fog around the intro. Push it with the mouse; it drifts off slowly when the story starts.
- `chapters.js`: builds the scenes.

| Chapter | You… | Built with |
|---|---|---|
| 01 opening | read two lines while the intro fog drifts off | SplitText |
| 02 starting | type a first line and press enter; your head critiques it and deletes it, until you just send something | GSAP timeline + ScrambleText |
| 03 during | watch: once the section is in view, a ~15 s sequence plays. Words blink in slowly around the conversation, a few coloured blocks appear (slow, so you can read the thoughts), faster and faster into chaos, then every word flickers out until only the conversation is left. Timings are in `T` at the top of `wordfield` in chapters.js. Scrolling back above it resets it. (`scene: 'thoughts'` switches back to the push-the-thoughts-away version.) | ScrollTrigger + ticker |
| 04 reading | hover a reply to hear what your head makes of it; "what if"s pile up while you dwell | ScrambleText |
| 05 afterwards | drag the clock hand through the night; a thought at each step, the page darkens | drag + ScrambleText |
| 06 what it costs | hold the mouse to push into the net until it tears; the lines you missed appear | canvas (demo 09, mouse) |
| 07 turning point | hold (mouse or space) to breathe in, let go to breathe out; each breath reveals a third of the message, then click each assumption | DrawSVG + ScrambleText |
| 08 living with it | move right (or lean in) and the rough figure softens | MorphSVG |

Lines in `after` (content.js) appear once a scene is done. Chapter titles scramble in, the short text
slides up line by line, there's a film-grain layer over everything and the page shifts to a calm tint
from the turning point on. For testing: double-click the phone to skip a breath.

## Technical limitations already handled

- Camera denied / missing / in use / unplugged → clear message + fallback (generated image or mouse)
- Page not on https/localhost → message
- ml5 failing to load or a model taking > 30 s → message + mouse fallback
- Dark rooms → auto-levels in the dither demo
- Jittery detections → smoothing + fade-out when a point is lost
