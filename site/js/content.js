// All the text on the page. Edit the words here.
// Each chapter is one screen; space moves to the next one.

const STORY = {
  title: 'Overthinking',
  intro: 'An interactive story about social anxiety. It works best with your camera. Nothing is recorded or sent anywhere.',

  // 02 · the eyes scene: lines appear while you look; on `trigger` lines the eyes come
  builds: {
    label: 'it builds slow',
    lines: [
      { at: 0, text: 'Social anxiety builds slow.' },
      { at: 0.06, text: 'For me, it crept in without me realising it was there.' },
      {
        at: 0.16,
        text: 'I became paranoid, it always felt like someone was looking at me, like everyone was judging me constantly.',
        trigger: true, // the eyes play once, here
        // small thoughts that pop up next to the eyes
        thoughts: ['do I look okay?', 'is there something on me?', 'did I say something weird?', 'did they hear me?', 'is my hair weird?', 'why did I laugh like that?', 'are they talking about me?', 'what are they looking at?', 'do I smell?', 'was that too loud?', 'is my shirt on wrong?', 'stop fidgeting'],
      },
      { at: 0.3, text: 'All of this pushed me to be cautious about every little thing about me.' },
    ],
  },

  // 03 · quick time events: game prompts flash around the text, faster and faster
  qte: {
    label: 'quick time events',
    lines: [
      'A million different things would go through my head. How I should say something, when I should smile, if I’m saying the right things.',
      'Eventually it became tiring just to initiate or “go through” a simple social interaction.',
    ],
    prompts: ['[SPACE] smile', '[←] look away', 'laugh now', 'say something', 'not that', '[↑] nod', 'too late', 'make eye contact', 'stop staring', 'reply', 'shorter', '[E] act normal', '[Q] ask a question', 'not too eager', '[↓] look down', 'say their name', 'too long', '[R] laugh it off', 'breathe', 'hands', 'agree', '[F] pay attention', 'wrap it up', 'say less'],
  },

  // 04 · a social grave: after the last sentence, the things I'd worry about type in and
  // replace each other, faster and faster, while the grave around the text gets deeper
  grave: {
    label: 'a social grave',
    lines: [
      'I’d avoid people’s eyes and close into myself.',
      'I’d skip things out of fear of embarrassment, sure I’d already dug myself a social grave I couldn’t climb out of.',
    ],
    growing: 'It was exhausting, I was becoming constantly dependent on what people would think',
    more: [
      'or say about me', 'or what I wore', 'or what I said', 'or did', 'or how I laughed', 'or how I walked',
      'or if I looked at them', 'or if I didn’t', 'or what I ate', 'or who I sat with', 'or how long I talked',
      'or how short', 'or my hair', 'or my shoes', 'or my voice', 'or what I posted', 'or didn’t post',
      'or what I liked', 'or who I liked', 'or how I stood', 'or where I put my hands', 'or what I meant',
    ],
    // what's said about you, buried in the dirt around the grave
    dirt: ['he’s so weird', 'he looks so ugly', 'what is he wearing', 'so weird', 'why is he even here', 'look at his hair', 'ew', 'nobody invited him', 'he’s so weird', 'don’t sit with him', 'what a loser', 'so weird…'],
  },

  // 05 · getting older, then the break-through screen
  older: {
    label: 'getting older',
    lines: [
      'Eventually, I got older. I met kinder people, who didn’t divide anyone by looks, fashion or how cool they were.',
      'People who <b>accepted me</b>, and thought I was cool in my own way.',
      'I was breaking away from the walls I set for myself, slowly pushing through all of the nauseating thoughts that went through my head.',
    ],
  },
  breakthrough: {
    label: 'break through',
    words: 'Just like I did, you can break through too.',
  },

  // 06 · seeing the sun (light from here on)
  sun: {
    label: 'seeing the sun',
    lines: [
      'It felt like I could finally see the sun again. Like it was alright to say something stupid, or something “wrong”.',
      'I didn’t have to be “cool” for other people anymore. I could be cool for <b>me</b>, and for the little guy staring back in the mirror.',
    ],
  },

  // 07 · remnants: you, in fog, with the eyes coming back. The red line asks you to clear
  // your head (rub your hand across your face); the last line comes once you have.
  remnants: {
    label: 'remnants',
    lines: [
      'I won’t pretend those people magically drop into your life, or that it ever fully ends.',
      'There are still days I see glimpses of my old behaviour.',
      'But I remind to ground myself.',
      'And it gets easier, day by day.',
    ],
  },

  // 08 · the end
  // 08 · the photo wall: photos of friends as ASCII (js/wall-ascii.js), pinned up one by one.
  // ascii: which photo, x / y: where it sits (% of the screen), size: character size in px,
  // r: tilt in degrees
  photos: [
    { ascii: 0, x: 5, y: 7, size: 7, r: -5 },
    { ascii: 1, x: 70, y: 6, size: 7, r: 4 },
    { ascii: 3, x: 4, y: 56, size: 7, r: 3 },
    { ascii: 2, x: 71, y: 57, size: 7, r: -4 },
    { ascii: 4, x: 37, y: 5, size: 6.5, r: 2 },
  ],

  you: {
    label: 'you can be you',
    lines: [
      'You don’t have to set rules and guidelines for yourself, or fight for people to accept you. You just have to find the ones who do.',
      'It’s not about turning a switch off or taking a pill. It’s about realising that <b>you can be you</b>.',
    ],
  },
};
