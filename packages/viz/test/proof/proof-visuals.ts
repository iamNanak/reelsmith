import type { TimelineWord, VizSpec } from '@reelsmith/schema';

/** One sample visual per template, with spoken words to time it against. */
export interface ProofCase {
  readonly name: string;
  readonly visual: VizSpec;
  /** The anchored words; the one marked emphasis is where values settle. */
  readonly words: readonly TimelineWord[];
}

/** Words spaced 300 ms apart from 1 s, one of them emphasised. */
export function spokenWords(text: string, emphasis: number): TimelineWord[] {
  return text.split(' ').map((word, i) => {
    const startMs = 1000 + i * 300;
    return {
      i,
      text: word,
      emphasis: i === emphasis,
      source: { startMs, endMs: startMs + 260 },
      output: { startMs, endMs: startMs + 260 },
    };
  });
}

export function spec(
  template: string,
  data: Record<string, unknown>,
  layout: VizSpec['layout'] = 'full-screen',
): VizSpec {
  return { template, anchor: { startWord: 0, endWord: 5 }, layout, data, theme: 'style-default' };
}

export const PROOF_CASES: readonly ProofCase[] = [
  {
    name: 'stat-counter',
    visual: spec('stat-counter', { value: 3_214_889, label: 'people watched the launch' }),
    words: spokenWords('over three point two million people watched', 4),
  },
  {
    name: 'comparison-bars',
    visual: spec('comparison-bars', {
      title: 'Monthly cost',
      unit: 'USD',
      items: [
        { label: 'Agency', value: 2000 },
        { label: 'Freelancer', value: 600 },
        { label: 'Our tool', value: 29, highlight: true },
      ],
    }),
    words: spokenWords('an agency costs two thousand a month', 4),
  },
  {
    name: 'line-reveal',
    visual: spec('line-reveal', {
      title: 'Subscribers',
      points: [
        { x: 2019, y: 1200 },
        { x: 2020, y: 4800 },
        { x: 2021, y: 9100 },
        { x: 2022, y: 18_000 },
        { x: 2023, y: 41_000 },
        { x: 2024, y: 96_000 },
      ],
    }),
    words: spokenWords('from twelve hundred to ninety six thousand', 6),
  },
  {
    name: 'progress-ring',
    visual: spec('progress-ring', { value: 68, label: 'of viewers leave in 3 seconds' }),
    words: spokenWords('sixty eight percent of viewers leave', 2),
  },
  {
    name: 'before-after',
    visual: spec('before-after', {
      title: 'Editing time',
      unit: 'hours',
      before: { label: 'By hand', value: 6 },
      after: { label: 'With Reelsmith', value: 0.5 },
    }),
    words: spokenWords('six hours by hand now thirty minutes', 5),
  },
  {
    name: 'steps-list',
    visual: spec('steps-list', {
      title: 'Three steps',
      steps: ['Hook in one second', 'Cut every pause', 'End on a question'],
    }),
    words: spokenWords('three steps hook cut and end', 0),
  },
  {
    name: 'timeline',
    visual: spec('timeline', {
      title: 'How we got here',
      items: [
        { date: '2019', label: 'First video' },
        { date: '2021', label: '100K followers' },
        { date: '2023', label: 'Quit my job' },
        { date: '2026', label: 'Launched the app', highlight: true },
      ],
    }),
    words: spokenWords('from twenty nineteen to twenty twenty six', 6),
  },
  {
    name: 'map-highlight',
    visual: spec('map-highlight', {
      title: 'Delhi to Dubai',
      places: [{ name: 'Delhi' }, { name: 'Dubai', highlight: true }],
      route: true,
    }),
    words: spokenWords('we moved from Delhi to Dubai', 5),
  },
  {
    name: 'map-highlight-countries',
    visual: spec('map-highlight', {
      places: [{ name: 'India', highlight: true }, { name: 'Pakistan' }, { name: 'Bangladesh' }],
    }),
    words: spokenWords('india pakistan and bangladesh together', 0),
  },
  {
    name: 'stat-counter-lower-plate',
    visual: spec('stat-counter', { value: 29, unit: 'USD', label: 'a month' }, 'lower-plate'),
    words: spokenWords('it costs just twenty nine dollars', 4),
  },
  {
    name: 'comparison-bars-behind-speaker',
    visual: spec(
      'comparison-bars',
      {
        unit: '%',
        items: [
          { label: 'Hook', value: 82, highlight: true },
          { label: 'No hook', value: 31 },
        ],
      },
      'behind-speaker',
    ),
    words: spokenWords('eighty two percent versus thirty one', 1),
  },
  {
    name: 'photo',
    visual: spec('photo', { image: '/pictures/cinema.jpg', caption: 'Opening night' }),
    words: spokenWords('it opened in cinemas across the country', 3),
  },
  {
    name: 'video',
    visual: spec('video', { video: '/clips/street.mp4', caption: 'Mumbai, 2024' }),
    words: spokenWords('the streets were packed every night', 3),
  },
  {
    name: 'key-word-lower-plate',
    visual: spec(
      'key-word',
      { word: 'Retention', sub: 'the only number that matters' },
      'lower-plate',
    ),
    words: spokenWords('the one thing that matters is retention', 6),
  },
  {
    name: 'key-word',
    visual: spec('key-word', { word: 'Consistency' }),
    words: spokenWords('what wins in the end is consistency', 6),
  },
  {
    name: 'short-list-lower-plate',
    visual: spec(
      'short-list',
      { title: 'What works', items: ['Hook fast', 'Cut pauses', 'Ask a question'] },
      'lower-plate',
    ),
    words: spokenWords('hook fast cut pauses ask a question', 6),
  },
  {
    name: 'process-flow',
    visual: spec('process-flow', {
      title: 'The workflow',
      nodes: [
        { label: 'Record' },
        { label: 'Write the plan' },
        { label: 'Render', highlight: true },
        { label: 'Post' },
      ],
    }),
    words: spokenWords('record write the plan render and post', 4),
  },
  {
    name: 'versus',
    visual: spec('versus', {
      title: 'Agency or app',
      left: { label: 'Agency', points: ['$2,000 a month', 'Two weeks'] },
      right: { label: 'Reelsmith', points: ['Free', 'Two minutes'] },
    }),
    words: spokenWords('an agency or reelsmith in two minutes', 3),
  },
  {
    name: 'receipt-card-post',
    visual: spec('receipt-card', {
      kind: 'post',
      source: 'X',
      author: '@naval',
      text: 'Learn to sell. Learn to build. If you can do both, you will be unstoppable.',
      date: '2019',
      url: 'x.com/naval',
    }),
    words: spokenWords('as naval put it learn to sell', 5),
  },
  {
    name: 'receipt-card-headline',
    visual: spec('receipt-card', {
      kind: 'headline',
      source: 'Reuters',
      author: 'Jane Doe',
      text: 'Short video overtakes TV for viewers under 25',
      date: '3 Dec 2026',
      url: 'reuters.com/tech',
    }),
    words: spokenWords('short video just overtook TV for young viewers', 3),
  },
  {
    name: 'receipt-card-quote',
    visual: spec('receipt-card', {
      kind: 'headline',
      source: 'Screen Realm',
      date: '30 Oct 2026',
      text: 'China’s first fully AI-generated film flops',
      excerpt: 'Future Past had earned just 1.41 million yuan by October 29.',
      url: 'screenrealm.com',
    }),
    words: spokenWords('it earned just 1,41 million yuan in a week', 4),
  },
  {
    name: 'receipt-card-chat',
    visual: spec('receipt-card', {
      kind: 'chat',
      source: 'Discord',
      messages: [
        { text: 'Is the beta out?' },
        { author: 'Priya', text: 'Shipping today' },
        { text: 'Finally!' },
      ],
      url: 'discord.gg/reels',
    }),
    words: spokenWords('people kept asking when the beta ships', 6),
  },
];

/** A proof case drawn with a reel-wide motion family. Kept apart so the no-family snapshot is untouched. */
export interface FamilyProofCase extends ProofCase {
  readonly family: 'pop' | 'slide' | 'type';
}

const COUNTER = PROOF_CASES[0] as ProofCase;

/** The `stat-counter` once per motion family. */
export const FAMILY_PROOF_CASES: readonly FamilyProofCase[] = (
  ['pop', 'slide', 'type'] as const
).map((family) => ({ ...COUNTER, name: `stat-counter-${family}`, family }));

/** ms from the first word: 40% into a 400 ms entrance that starts 200 ms ahead of it. */
export const MID_ENTRANCE_OFFSET_MS = -40;

/** Source-card proofs: a tall light article and a dark landscape page. Kept apart from the absent snapshot. */
export const SOURCE_CARD_PROOF_CASES: readonly ProofCase[] = [
  {
    name: 'source-card-article',
    visual: spec('source-card', {
      image: '/clips/article.png',
      imageSize: { width: 1290, height: 2796 },
      quotes: [
        {
          text: 'Rents in the city rose forty percent in two years',
          boxes: [
            { x: 0.06, y: 0.42, width: 0.88, height: 0.024 },
            { x: 0.06, y: 0.446, width: 0.5, height: 0.024 },
          ],
        },
      ],
      source: 'example.com',
    }),
    words: spokenWords('rents in the city rose forty percent', 5),
  },
  {
    name: 'source-card-dark-landscape',
    visual: spec('source-card', {
      image: '/clips/dashboard.png',
      imageSize: { width: 1440, height: 900 },
      page: 'dark',
      quotes: [
        { text: 'Revenue doubled in Q3', boxes: [{ x: 0.3, y: 0.4, width: 0.4, height: 0.05 }] },
      ],
      source: 'example.org',
    }),
    words: spokenWords('look revenue doubled in Q3 alone', 2),
  },
];
