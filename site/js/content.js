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
      { at: 0.04, text: 'For me, it crept in without me realising it was there.', trigger: true },
      { at: 0.2, text: 'Mostly due to bullying I became paranoid, it always felt like someone was looking at me, like every laugh I heard was mocking me, like everyone was judging me constantly.' },
      {
        at: 0.62,
        text: 'It felt like every eye in the room was always pinned to me, which meant that I had to be cautious about every little thing about me.',
        trigger: true,
        // small thoughts that pop up next to the eyes on this line
        thoughts: ['do I look okay?', 'is there something on me?', 'did I say something weird?', 'did they hear me?', 'is my hair weird?', 'why did I laugh like that?', 'are they talking about me?', 'what are they looking at?', 'do I smell?', 'was that too loud?', 'is my shirt on wrong?', 'stop fidgeting'],
      },
    ],
  },

  // 03 · quick time events: game prompts flash around the text, faster and faster
  qte: {
    label: 'quick time events',
    lines: [
      'It made me paranoid about what I’d say, how I’d say it and when I said it.',
      'I had to go through hoops with every conversation, trying to balance being “normal” whilst also trying to say what I wanted.',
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
      'I was breaking away from the walls I set for myself, slowly pushing through all of the nauseating never-ending slew of thoughts that went through my head every moment.',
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
  you: {
    label: 'you can be you',
    lines: [
      'You don’t have to set rules and guidelines for yourself, or fight for people to accept you. You just have to find the ones who do. They might be sitting right in front of you.',
      'It’s not about turning a switch off or taking a pill. It’s about realising that <b>you can be you</b>.',
    ],
  },
};
