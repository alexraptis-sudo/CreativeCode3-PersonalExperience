// The page text, short version: every chapter is one scene you DO something in,
// with a line or two around it. Edit the words here.
// The long version of the story is kept in content-long.js (not loaded).
//
// Each chapter:
//   id, title     used for the label top left and the chapter heading
//   lines         short text shown before the scene
//   scene         which interaction to build (see chapters.js)
//   hint          small instruction under the scene ({ mouse, camera })
//   after         lines that appear once you've done the scene (optional)
//   ...           whatever the scene needs (replies, message, ...)

const SECTIONS = [
  {
    id: 'opening',
    title: 'Opening',
    lines: [
      'This is about living with social anxiety, and a head that doesn’t stop thinking.',
      'Not the big moments. The ordinary ones.',
    ],
    scene: 'none',
  },
  {
    id: 'starting',
    title: 'Starting a conversation',
    lines: ['Before you even say hi, you rehearse it.'],
    scene: 'typing',
    hint: { mouse: 'Type a first line and press enter.', camera: 'Type a first line and press enter.' },
    // what your head says about each try, in order
    critic: ['too eager.', 'too cold. they’ll think you’re annoyed.', 'just say hey. no. wait.'],
    after: ['By the time you’ve decided, they’ve walked past.'],
  },
  {
    id: 'during',
    title: 'During a conversation',
    lines: ['Once it’s happening, you’re in the conversation and watching yourself in it.'],
    scene: 'wordfield', // 'thoughts' = the push-the-thoughts-away version
    exchange: ['“Hey, how’s it going?”', '“Good, yeah. You?”', '“Good! Busy week, you know how it is.”', '“Yeah, totally.”'],
    thoughts: ['too eager', 'short answer', 'are they annoyed?', 'why did i say that', 'they’re not listening', 'wrap it up', 'say less', 'weird', 'stupid', 'awkward', 'nobody asked', 'stop talking'],
    // the noise around the conversation in the scroll version
    noise: 'too eager tone it down short answer are they annoyed why did i say that they are not listening wrap it up say less weird stupid awkward nobody asked stop talking was that too much did that sound stupid my voice is doing something weird look at them they are looking at their phone what if they hate this keep it short smile now not like that you are talking too fast breathe they said yeah too quickly finish the sentence or dont they want to leave what do i do with my hands eye contact too much eye contact say something funny no not that',
    after: ['Somewhere in all of that was the actual conversation.'],
  },
  {
    id: 'reading',
    title: 'Reading between the lines',
    lines: ['A short reply never feels like just a short reply.'],
    scene: 'replies',
    hint: { mouse: 'Hover over a reply.', camera: 'Hover over a reply.' },
    replies: [
      ['“Not much, just stayed in.”', 'not much with you, anyway.'],
      ['“Haha, yeah.”', 'that was a pity laugh.'],
      ['“I’ve got to go.”', 'finally, an excuse.'],
    ],
  },
  {
    id: 'afterwards',
    title: 'Afterwards',
    lines: ['Hours later, it comes back. It’s worst at night.'],
    scene: 'clock',
    hint: { mouse: 'Drag the clock through the night.', camera: 'Drag the clock through the night.' },
    clock: [
      ['23:40', 'it was probably fine.'],
      ['00:15', 'but “you too” though.'],
      ['01:02', 'should i text them?'],
      ['01:47', 'no. that would be weirder.'],
      ['03:12', 'they’ve forgotten. i haven’t.'],
    ],
  },
  {
    id: 'costs',
    title: 'What it costs',
    lines: ['While you’re busy checking yourself, you miss what they actually said.'],
    scene: 'breakout',
    hint: { mouse: 'Hold the mouse button to push through.', camera: 'Push your hands toward the camera.' },
    missed: ['“I’ve had a rough week, actually.”', '“How’s your project going?”'],
  },
  {
    id: 'turning',
    title: 'The turning point',
    lines: ['It changed slowly. The story I was so sure of kept turning out to be wrong.', 'Then a message comes in.'],
    scene: 'breathe',
    hint: { mouse: 'Hold the mouse button (or space) to breathe in, let go to breathe out.', camera: 'Breathe slowly.' },
    message: 'hey, sorry I had to run, my bus was leaving. coffee next week?',
    assumptions: [
      ['they wanted to get away', 'their bus was leaving'],
      ['they weren’t listening', 'they asked about you, and you missed it'],
      ['they don’t want to talk to you', 'they want to get coffee'],
    ],
    after: ['Most of the time, that’s it.'],
  },
  {
    id: 'living',
    title: 'Living with it',
    lines: ['Today I overthink a lot less. It still happens. I just catch it sooner.'],
    scene: 'lean',
    hint: { mouse: 'Move the mouse to the right.', camera: 'Lean in towards the screen.' },
    after: ['It isn’t gone, and I don’t think it has to be. It’s just not the loudest voice in the room anymore.'],
  },
];
