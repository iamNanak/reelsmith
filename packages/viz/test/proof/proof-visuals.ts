import type { TimelineWord, VizSpec } from '@reelsmith/schema';

/** One sample visual per template, with spoken words to time it against. */
export interface ProofCase {
  readonly name: string;
  readonly visual: VizSpec;
  /** The anchored words; the one marked emphasis is where values settle. */
  readonly words: readonly TimelineWord[];
}

/** Words spaced 300 ms apart from 1 s, one of them emphasised. */
function spokenWords(text: string, emphasis: number): TimelineWord[] {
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

function spec(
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
];
