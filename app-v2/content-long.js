// The page content (Script v2). Edit this file to change the text and the placeholders.
// Loaded before script.js, which renders it.

// The page content, straight from Script v2.
// Block types:
//   p           → a paragraph of text
//   note        → a small marker for a light animation on the text around it
//   anim        → an outlined box where a scroll animation will go (from the demos)
//   interaction → an outlined box where the visitor takes part; it GATES the page:
//                 nothing after it shows until it's done
// `preview` lines are shown inside a box so you can see what it will contain.
//
// Layout per section (or per part of a section):
//   layout: 'column' (default) · 'split' (left + right) · 'split3' (left + centre + right)
//   side:   which column a block goes in. Default: left in 'split', centre in 'split3'.
//   A section can have `parts` (each with its own layout) instead of `blocks`.
//   revealAfter: marks a block that only appears once an interaction is done.
//   visual: a real visual (kind: 'clock' | 'spiral' | 'phone') with a small explanation box under it.
//           `explains` says whether the box describes an 'animation' or an 'interaction'.

const SECTIONS = [
  {
    id: 'opening',
    title: 'Opening',
    blocks: [
      { type: 'note', text: 'Title and paragraphs fade up as they enter', source: '04 intro · ScrollTrigger toggleActions' },
      { type: 'p', text: 'This page is about what it’s like to live with social anxiety and a head that doesn’t stop thinking. Not the big moments, but the ordinary ones: saying hi, small talk, a reply that was a bit short.' },
      { type: 'p', text: 'From the outside, most of it looks like nothing. Someone having a normal conversation. On the inside, a lot more is going on.' },
      { type: 'p', text: 'This is what that inside looks like, for me.' },
    ],
  },
  {
    id: 'starting',
    title: 'Starting a conversation',
    layout: 'split',
    blocks: [
      { type: 'p', text: 'For a lot of people, starting a conversation is something you just do. You see someone you know, you say hi, and it goes from there. When you overthink, it starts long before that. You see them across the room and the dread is already there.' },
      {
        type: 'anim',
        name: 'Typing opener',
        source: 'GSAP timeline (TextPlugin or ScrambleText)',
        desc: 'One opening line types itself, gets deleted, retypes, then settles.',
        preview: ['hey', 'hi!', 'hey, how are you'],
        size: 'small',
        side: 'right',
      },
      { type: 'p', text: 'So you rehearse. You run the first few lines in your head, sometimes for minutes, sometimes until the moment has passed and they’ve walked away. Sometimes that’s almost a relief.' },
      { type: 'p', text: 'And when you do start talking, the first sentence comes out different from the one you practised. The conversation has started, and you’re already behind.' },
    ],
  },
  {
    id: 'during',
    title: 'During a conversation',
    layout: 'split',
    blocks: [
      { type: 'p', side: 'right', text: 'Once a conversation is actually happening, you’re not just in it. You’re also watching it, like a second version of you standing next to you, taking notes.' },
      { type: 'p', side: 'right', text: 'You check everything you say, often while you’re still saying it. Was that too much? Did that sound stupid? Did my voice do something weird? Every sentence passes through a filter before it leaves, and some don’t make it out at all. You keep the safe ones and swallow the rest.' },
      { type: 'p', side: 'right', text: 'At the same time you’re reading the other person. Their face, their tone, how long they take to answer. A short reply feels like a sign. A glance at their phone feels like a verdict. You’re trying to work out what they think of you while also trying to have a normal conversation, and doing both at once is exhausting.' },
      { type: 'p', side: 'right', text: 'And then there’s the feeling that they aren’t really listening. You’re talking, and it feels like your words land nowhere. Their eyes drift, they say “yeah” a little too quickly, and you start cutting your own sentences short, because why finish them.' },
      {
        type: 'anim',
        name: 'Pinned conversation',
        source: '04 message pin + SplitText (05)',
        desc: 'Pinned while scrolling: the exchange appears line by line, the thoughts underneath in smaller grey type, getting more crowded. Pin releases at the end.',
        preview: [
          '“Hey, how’s it going?” — too eager. tone it down.',
          '“Good, yeah. You?” — short answer. are they annoyed?',
          '“Good! Busy week, you know how it is.” — why did i say that.',
          '“Yeah, totally.” — they’re not listening. wrap it up.',
        ],
        size: 'pinned',
        side: 'left',
      },
    ],
  },
  {
    id: 'reading',
    title: 'Reading between the lines',
    layout: 'split3',
    blocks: [
      { type: 'p', text: 'Part of overthinking is never taking things at face value. When someone says something, you hear the words, and then you start looking for what’s behind them.' },
      { type: 'p', text: 'It often feels like people are hiding something. That they’re being polite instead of honest, that there’s a real opinion underneath that they won’t say to your face. “It’s fine” can’t just mean it’s fine. “Not much” can’t just mean not much.' },
      { type: 'p', text: 'The hard part is that there’s no way to check. You can’t ask “did you mean that, or did you mean something else?” without making it strange. So the question stays in your head, and your head fills in the answer, usually the worst one available.' },
      {
        type: 'anim',
        name: 'Replies scramble',
        source: 'ScrambleText (05) + ScrollTrigger',
        desc: 'Each reply scrambles into what your head makes of it as you scroll past. The original stays in small type underneath.',
        preview: ['“Not much, just stayed in.” → not much with you, anyway.', '“Haha, yeah.” → that was a pity laugh.', '“I’ve got to go.” → finally, an excuse.'],
        size: 'medium',
        side: 'right',
      },
      {
        type: 'visual',
        kind: 'spiral',
        explains: 'animation',
        name: '“What if” spiral',
        source: '04 spiral (pinned, scrubbed)',
        desc: 'One “what if” multiplies into twenty as you scroll and crowds the space.',
        side: 'left',
      },
    ],
  },
  {
    id: 'afterwards',
    title: 'Afterwards',
    layout: 'split',
    blocks: [
      { type: 'p', side: 'right', text: 'The conversation ends, but it doesn’t really end. Hours later you’re still going over it. What you said, how you said it, what they said back, how long they paused.' },
      { type: 'p', side: 'right', text: 'Every replay changes it a little. A neutral moment becomes awkward. An awkward moment becomes a disaster. One sentence you said, often something tiny like answering “see you” with “you too”, gets stuck and plays on repeat.' },
      { type: 'p', side: 'right', text: 'It’s worst at night. Everything is quiet, nothing else needs your attention, and the conversation comes back. You think about texting them to explain, then decide that would make it weirder. You tell yourself they’ve forgotten about it already. You haven’t.' },
      {
        type: 'visual',
        kind: 'clock',
        explains: 'animation',
        name: '3 a.m. clock',
        source: '04 clock (scrubbed, onUpdate)',
        desc: 'Scrolling moves the time from 23:00 to 03:12 while the background darkens. A short thought appears at each step.',
        lines: [
          ['23:40', 'it was probably fine.'],
          ['00:15', 'but “you too” though.'],
          ['01:02', 'should i text them?'],
          ['01:47', 'no. that would be weirder.'],
          ['03:12', 'they’ve forgotten. i haven’t.'],
        ],
        side: 'left',
      },
    ],
  },
  {
    id: 'costs',
    title: 'What it costs',
    blocks: [
      { type: 'p', text: 'The whole process is mentally exhausting.' },
      { type: 'p', text: 'So sometimes you avoid it. You put your headphones in, take the longer way round, look at your phone at the right moment. Not because you don’t like people, but because you know what it will cost afterwards.' },
      { type: 'p', text: 'And there’s something that took me a long time to notice. While you’re busy checking yourself and decoding them, you miss what they’re actually saying. The question they asked about you. The thing they mentioned about their week. The feeling that they weren’t listening often goes both ways: you weren’t fully there either, because your head was full.' },
      { type: 'note', text: 'The paragraph above blurs and drifts as fog builds around it', source: 'SplitText fog (05)' },
      {
        type: 'interaction',
        id: 'fog',
        name: 'Clear your head',
        source: 'bodyPose head fog (03)',
        desc: 'The camera turns on and fog gathers around the visitor’s own head. They clear it with their hands; as it lifts, the lines they missed become readable.',
        preview: ['“I’ve had a rough week, actually.”', '“How’s your project going?”'],
        signal: 'openness',
        hint: { camera: 'Brush the fog away from your head.', mouse: 'Move the mouse up to clear the fog.' },
        done: { mode: 'hold', at: 0.85, ms: 1000 },
      },
    ],
  },
  {
    id: 'turning',
    title: 'The turning point',
    parts: [
      {
        layout: 'column',
        blocks: [
      { type: 'note', text: 'Background shifts from dark to calm as the section begins', source: '04 breathe section' },
      { type: 'p', text: 'For a long time, all of this was just how it was. I didn’t see it as something that could change.' },
      { type: 'p', text: 'But it did, slowly. Not through one big moment, but because the same thing kept happening: the story I was so sure of turned out to be wrong. Again and again, until I started to notice the pattern.' },
        ],
      },
      {
        layout: 'split',
        blocks: [
      {
        type: 'visual',
        kind: 'phone',
        explains: 'interaction',
        side: 'left',
        message: 'hey, sorry I had to run, my bus was leaving. coffee next week?',
        name: 'Breathe to read the message',
        source: 'breath model + DrawSVG ring (06)',
        desc: 'The message arrives with its text hidden. The visitor breathes along with the ring at the bottom of the screen; every completed breath reveals more of the message, so after the third it can be read in full.',
      },
      { type: 'p', side: 'right', text: 'Usually, you receive a message from someone you talked to who gave you bad signals. You’ve been overthinking your last conversation for the past few days, because they didn’t seem to like talking to you and they left in a rush, like they were trying to avoid you. Then the text reads:' },
      { type: 'p', side: 'right', revealAfter: 'the breaths', text: 'That’s it. Most of the time, that’s it. The story in your head was much bigger than what actually happened. What felt like signs were usually just people being tired, busy, distracted, or dealing with their own things.' },
      {
        type: 'anim',
        side: 'right',
        revealAfter: 'the breaths',
        name: 'Assumptions → what was actually going on',
        source: '04 pin + ScrambleText (05)',
        desc: 'The section pins. While it’s pinned, each assumption scrambles into what was actually going on, one after the other. Once all of them are revealed, the pin releases and the text continues.',
        preview: [
          'they wanted to get away → their bus was leaving',
          'they weren’t listening → they asked about you, and you missed it',
          'they don’t want to talk to you → they want to get coffee',
        ],
        size: 'pinned',
      },
      { type: 'p', side: 'right', text: 'Seeing that once didn’t switch the thinking off. What slowly changed things was learning to slow down long enough to check. Something as simple as a few slow breaths before opening a message, or before assuming the worst, gives the facts a chance to arrive before the story does.' },
        ],
      },
    ],
  },
  {
    id: 'living',
    title: 'Living with it',
    blocks: [
      { type: 'p', text: 'Today, I overthink a lot less than I used to. Conversations don’t take over my whole evening anymore. Most of the time I say hi, talk, and walk away without replaying it.' },
      { type: 'p', text: 'It still happens. Some days a short reply still turns into a verdict, and a sentence I said still comes back at night. The difference is that I recognise it now while it’s happening. I can catch the story before it gets big, ask what someone meant instead of guessing, and actually be there to hear the answer.' },
      {
        type: 'interaction',
        id: 'lean',
        name: 'Lean in',
        source: 'MorphSVG driven by closeness (06, 07)',
        desc: 'A rough, dark figure, like the ones the overthinking imagined. As the visitor leans in, it softens into a warm, simple shape. Once it’s soft, the last line appears.',
        signal: 'closeness',
        hint: { camera: 'Lean in towards the screen.', mouse: 'Move the mouse to the right.' },
        done: { mode: 'hold', at: 0.85, ms: 1000 },
      },
      { type: 'p', text: 'It isn’t gone, and I don’t think it has to be. It’s just not the loudest voice in the room anymore.', className: 'last' },
    ],
  },
];
