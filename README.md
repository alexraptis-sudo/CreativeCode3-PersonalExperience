# The slow creep · Creative Code 3

**The project is the final site in `site/`.** Opening the repo's GitHub Pages address goes straight to it (the root `index.html` forwards there). It's described in the section **Final site (`site/`): The slow creep** below. All the other sections are the research and experiments that led to it, kept for reference; the old overview page of the demos is `research.html`.

---

# Experiments & Research (Milestone 2)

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

## Final site (`site/`): The slow creep

**The slow creep** is an interactive story about social anxiety: how it creeps in slowly, takes over every conversation, and eases once you find people who accept you. You read it one screen at a time, and in several chapters the page reacts to you through your webcam: your eyes, your face and your hands become part of the story.

It's online on GitHub Pages, at `site/` under this repo's Pages address. The demos and app skeletons above are unchanged; `site/` is the finished piece built from them.

### Chapter by chapter

| Chapter | What happens | Driven by |
|---|---|---|
| Start | A slow, dark noise pattern behind the title (demo 10). You choose to start with or without the camera; the buttons disappear once you've chosen. | canvas + GSAP ticker |
| 02 · It builds slow | The story appears line by line while you look at the screen. On "I became paranoid…", ASCII eyes gather around the text, with small worries next to them ("do I look okay?", "did they hear me?"). Once you've had time to read, the line turns into prompts telling you to look away. Look away and the eyes close (demo 11). | **ml5 faceMesh**: where your irises sit between the corners of your eyes, and which way your head is turned |
| 03 · Quick time events | The screen around the text fills with game-like prompts ("[SPACE] smile", "too late"). They flash slowly while you read the first paragraph, faster and faster while you read the second, then flicker out. Timed to reading speed. | GSAP timeline |
| 04 · A social grave | The worries type in and replace each other, faster each time, while the grave around the text digs deeper: ASCII dirt with what people said buried in it. At the bottom, a bed of roses blooms in. | GSAP timeline |
| 05 · Getting older | Text split across the screen. A few eyes with golden irises blink open, follow your cursor, then close once "People who accepted me" has come in. | SplitText, GSAP ticker |
| Break-through | "Just like I did, you can break through too." You push your hands toward the screen against a net (demo 09). It resists, pushes back if you go too fast or stop, turns red, and tears if you hold it there. | **ml5 handPose**: how big your palm looks compared to its resting size = how close it is |
| 06 · Seeing the sun | Appears on the light behind the torn net, without scrolling: an ASCII sun rises next to the text. | GSAP |
| 07 · Remnants | You, as a dithered ASCII figure (your webcam, demo 01 style), with fog around your head. The eyes from 02 slowly gather around you. A red line: "But I remind to ground myself." Rub your hand across your face, once or twice: the fog clears, the eyes close, and "And it gets easier, day by day." comes in. | **ml5 faceMesh** (finding your face), then **ml5 handPose** (the rub) |
| 08 · You can be you | A wall of photos of friends, turned into ASCII prints and pinned up one by one around the text. | GSAP, ASCII generated once from the photos |

Every chapter's label scrambles in (ScrambleText) and its text slides up line by line (SplitText).

### How it meets the brief

- **2 ml5 models:** faceMesh (02, 07) and handPose (break-through, 07). Only one runs at a time, and each starts only once a scroll has finished, which keeps the page smooth.
- **GSAP ScrollTrigger + plugins:** ScrollTrigger starts and stops each chapter when it comes into view. Also ScrollToPlugin (moving between chapters), SplitText and ScrambleTextPlugin (all the text), and the GSAP ticker for the canvas scenes.
- **Online:** GitHub Pages (https, which the camera needs).
- **Desktop only:** phones and small screens get a short "open this on a computer" message, and nothing else loads.
- **Error handling:** see below.

### How to use it

| Key | Does |
|---|---|
| space | next chapter (on the start screen: start with the camera) |
| shift + space | previous chapter |
| C | "I'm looking at the screen": recalibrates the eye tracking for your setup |
| H | hide the small hints |
| T | slower pace (×1.6), for presenting; press again to go back |

Nothing moves on by itself: you decide when to go on.

**Without a camera:** everything works with the mouse.
- In 02, keeping the mouse still counts as reading (looking), and moving it for about 3 seconds counts as looking away.
- At the break-through, the cursor is your hand and holding the mouse button pushes.
- In 07, moving the mouse back and forth over the face clears your head.

### Technical limitations (and how they're handled)

- **Camera denied, missing, in use by another app, or unplugged mid-story:** a short message saying what happened, and the story continues with the mouse.
- **Page not on https or localhost:** the browser blocks the camera; the site says so and uses the mouse.
- **ml5 doesn't load, or a model takes too long:** a message, and the mouse fallback. If only handPose fails, the eye tracking still works and only the hand parts use the mouse.
- **handPose not ready yet** when a hand chapter starts: it shows "Loading the hand tracking…" and starts by itself as soon as it's ready.
- **Errors inside the tracking callbacks** are caught, so one bad frame can't stop the story.
- **Performance:** two models at once would make the page stutter, so only one runs at a time, and each scene's animation loop only runs while its chapter is on screen. Loading is spread out: faceMesh loads and warms up on the start screen (its first detection is the slow one), handPose loads a few seconds into 02, and models only start detecting once a scroll has finished.
- **Browser:** made and tested in Chrome. Firefox-based browsers run handPose noticeably slower.
- **Eye tracking** depends on light and how you sit; press C while looking at the screen to recalibrate. It tracks *looking at the screen vs. away*, not exactly where you're looking (an earlier gaze-point version was too inaccurate).
- **Hand depth** is measured from how big your palm looks, so it's calibrated to your hand when you first hold it still.
- **The rub in 07** uses where your face was just before handPose takes over (your hand covers it while you rub), so it works best if you don't move your head much.

### Files

- `js/content.js`: all the text (edit the words here), plus the photo positions for 08.
- `js/core.js`: camera, loading the models, error messages.
- `js/fold.js`: the noise pattern on the start screen.
- `js/eyes.js`: 02, the eyes (faceMesh).
- `js/breakout.js`: the break-through net (handPose).
- `js/mirror.js`: 07, the figure, fog and rub (faceMesh, then handPose).
- `js/wall-ascii.js`: the ASCII versions of the photos for 08.
- `js/chapters.js`: the other chapters' animations.
- `js/main.js`: navigation, which model runs when, loading order, keys.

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
