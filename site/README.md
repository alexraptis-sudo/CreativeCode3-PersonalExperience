# The slow creep

**The slow creep** is an interactive story about social anxiety: how it creeps in slowly, takes over every conversation, and eases once you find people who accept you. You read it one screen at a time, and in several chapters the page reacts to you through your webcam: your eyes, your face and your hands become part of the story.

Live: https://alexraptis-sudo.github.io/CreativeCode3-PersonalExperience/

Creative Code 3 · Alexandros Raptis

## Run it

- **Easiest:** open the live link above in Chrome and allow the camera.
- **From this folder:** open `index.html` in Chrome (double-click, or *Open with Live Server* in VS Code). An internet connection is needed: GSAP, ml5 and the ml5 models load from a CDN. Chrome allows the camera on a local file; other browsers may not, and then the site continues with the mouse.
- Desktop only, made and tested in Chrome.

## Chapter by chapter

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

## How it meets the brief

- **2 ml5 models:** faceMesh (02, 07) and handPose (break-through, 07). Only one runs at a time, and each starts only once a scroll has finished, which keeps the page smooth.
- **GSAP ScrollTrigger + plugins:** ScrollTrigger starts and stops each chapter when it comes into view. Also ScrollToPlugin (moving between chapters), SplitText and ScrambleTextPlugin (all the text), and the GSAP ticker for the canvas scenes.
- **Online:** GitHub Pages (https, which the camera needs).
- **Desktop only:** phones and small screens get a short "open this on a computer" message, and nothing else loads.
- **Error handling:** see below.

## How to use it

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

## Technical limitations (and how they're handled)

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

## Files

- `js/content.js`: all the text (edit the words here), plus the photo positions for 08.
- `js/core.js`: camera, loading the models, error messages.
- `js/fold.js`: the noise pattern on the start screen.
- `js/eyes.js`: 02, the eyes (faceMesh).
- `js/breakout.js`: the break-through net (handPose).
- `js/mirror.js`: 07, the figure, fog and rub (faceMesh, then handPose).
- `js/wall-ascii.js`: the ASCII versions of the photos for 08.
- `js/chapters.js`: the other chapters' animations.
- `js/main.js`: navigation, which model runs when, loading order, keys.
