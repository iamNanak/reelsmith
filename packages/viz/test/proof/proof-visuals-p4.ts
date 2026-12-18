import { spec, spokenWords, type ProofCase } from './proof-visuals.js';

/** Phase 4 proof cases, one per new template. Kept apart so the absent snapshot never reads them. */
export const P4_PROOF_CASES: ProofCase[] = [
  {
    name: 'key-word-glyph-icon',
    visual: spec('key-word', { word: 'Launch day', sub: 'ship it today', glyph: 'icon:rocket' }),
    words: spokenWords('today is our launch day finally', 4),
  },
  {
    name: 'key-word-glyph-emoji',
    visual: spec('key-word', { word: 'On fire', glyph: 'emoji:🔥' }),
    words: spokenWords('this week sales are on fire', 5),
  },
  {
    name: 'quote-card',
    visual: spec('quote-card', {
      quote: 'Ship small. Ship daily. Let users tell you what is next.',
      author: 'A founder',
    }),
    words: spokenWords('my favourite advice ship small ship daily', 6),
  },
  {
    name: 'hype-meter',
    visual: spec('hype-meter', { label: 'Hype', value: 90 }),
    words: spokenWords('the hype is at ninety percent', 4),
  },
  {
    name: 'poll',
    visual: spec('poll', {
      question: 'Rent or buy?',
      options: [
        { label: 'Rent', percent: 62 },
        { label: 'Buy', percent: 31 },
        { label: 'Depends', percent: 7 },
      ],
      votes: 12480,
    }),
    words: spokenWords('sixty two percent would rather rent', 0),
  },
  {
    name: 'countdown',
    visual: spec('countdown', { from: 5, label: 'Launch in' }),
    words: spokenWords('launch in five four three two one go', 7),
  },
  {
    name: 'bar-race',
    visual: spec('bar-race', {
      title: 'Monthly users',
      unit: 'k',
      items: [
        { label: 'Our app', highlight: true },
        { label: 'Rival A' },
        { label: 'Rival B' },
        { label: 'Rival C' },
      ],
      frames: [
        { label: '2021', values: [20, 60, 45, 30] },
        { label: '2022', values: [40, 62, 50, 38] },
        { label: '2023', values: [70, 66, 55, 41] },
        { label: '2024', values: [120, 70, 58, 44] },
      ],
    }),
    words: spokenWords('our app overtook every rival by 2024', 5),
  },
  {
    name: 'search-bar',
    visual: spec('search-bar', {
      query: 'best AI agent for coding',
      suggestions: ['best AI agent for coding free', 'best AI agent for coding 2026'],
    }),
    words: spokenWords('people keep searching for the best agent', 6),
  },
  {
    name: 'social-proof-comment',
    visual: spec('social-proof', {
      kind: 'comment',
      handle: '@maya.codes',
      text: 'This cut my editing time in half. Where has this been all my life?',
    }),
    words: spokenWords('people keep saying this saved them hours', 5),
  },
  {
    name: 'social-proof-followers',
    visual: spec('social-proof', {
      kind: 'followers',
      from: 92000,
      to: 100000,
      milestone: '100K club',
    }),
    words: spokenWords('we just crossed one hundred thousand followers', 4),
  },
  {
    name: 'social-proof-likes',
    visual: spec('social-proof', { kind: 'likes', count: 48200 }),
    words: spokenWords('that post got forty eight thousand likes', 4),
  },
  {
    name: 'device-frame-browser',
    visual: spec('device-frame', {
      device: 'browser',
      media: '/pictures/cinema.jpg',
      url: 'example.com/plans',
      scroll: 0.3,
      click: { x: 0.5, y: 0.4 },
    }),
    words: spokenWords('the pricing page is simple', 4),
  },
  {
    name: 'device-frame-phone',
    visual: spec('device-frame', {
      device: 'phone',
      media: '/clips/street.mp4',
      click: { x: 0.5, y: 0.6 },
    }),
    words: spokenWords('then you just tap here', 4),
  },
  {
    name: 'scene',
    visual: spec('scene', {
      title: 'Where my salary goes',
      pieces: [
        { id: 'me', kind: 'icon', value: 'user', place: 'left' },
        { id: 'bank', kind: 'icon', value: 'landmark', place: 'right', atWord: 2 },
        { kind: 'arrow', from: 'me', to: 'bank', atWord: 2 },
        {
          id: 'tax',
          kind: 'number',
          value: '30%',
          place: { nextTo: 'bank', side: 'below' },
          atWord: 4,
        },
        { kind: 'line', from: 'bank', to: 'tax', atWord: 4 },
        { kind: 'emoji', value: '🔥', place: 'top', atWord: 1 },
      ],
    }),
    words: spokenWords('my pay goes to tax first', 4),
  },
  {
    name: 'scene-labels',
    visual: spec('scene', {
      title: 'One month of salary',
      pieces: [
        { id: 'pay', kind: 'text', value: 'Salary', place: 'top' },
        { id: 'tax', kind: 'text', value: 'Income tax', place: 'left', atWord: 1 },
        { id: 'cut', kind: 'number', value: '₹4.5L', place: 'bottom-left', atWord: 2 },
        { kind: 'arrow', from: 'pay', to: 'tax', atWord: 1 },
        { kind: 'arrow', from: 'tax', to: 'cut', atWord: 2 },
        { id: 'save', kind: 'icon', value: 'piggy-bank', place: 'bottom-right', atWord: 4 },
      ],
    }),
    words: spokenWords('my salary loses income tax first', 4),
  },
];
