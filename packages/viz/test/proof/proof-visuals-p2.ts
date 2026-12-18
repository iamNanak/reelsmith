import { spec, spokenWords, type ProofCase } from './proof-visuals.js';

const RENT_OR_BUY =
  'Rent or buy over five years renting costs eighteen lakh buying costs twenty five lakh so renting wins by seven lakh but over ten years renting costs forty lakh and buying only thirty three';

const VERSUS_DATA = {
  title: 'Rent or buy? (5 years)',
  left: { label: 'Rent', value: '₹18 L' },
  right: { label: 'Buy', value: '₹25 L' },
  highlight: 'right',
};

/** Phase 2 proof cases (boards that build up). Kept apart so the absent snapshot never reads them. */
export const P2_PROOF_CASES: ProofCase[] = [
  {
    name: 'versus-rent-or-buy',
    visual: {
      ...spec('versus', {
        ...VERSUS_DATA,
        actions: [
          { atWord: 8, do: 'reveal', target: 'left' },
          { atWord: 10, do: 'focus', target: 'right' },
          { atWord: 12, do: 'reveal', target: 'right' },
          { atWord: 16, do: 'focus', target: 'left' },
          { atWord: 17, do: 'win', target: 'left' },
          { atWord: 17, do: 'lose', target: 'right' },
          { atWord: 19, do: 'pill', text: 'Renting cheaper by ₹7 L' },
          { atWord: 22, do: 'title', text: 'Over 10 years?' },
          { atWord: 27, do: 'reveal', target: 'left', text: '₹40 L' },
          { atWord: 32, do: 'reveal', target: 'right', text: '₹33 L' },
          { atWord: 33, do: 'win', target: 'right' },
          { atWord: 33, do: 'lose', target: 'left' },
        ],
      }),
      anchor: { startWord: 0, endWord: 33 },
    },
    words: spokenWords(RENT_OR_BUY, 17),
  },
  {
    // The same board part-way: first scenario decided, pill showing, before the title flips it.
    name: 'versus-rent-or-buy-mid',
    visual: {
      ...spec('versus', {
        ...VERSUS_DATA,
        actions: [
          { atWord: 8, do: 'reveal', target: 'left' },
          { atWord: 10, do: 'focus', target: 'right' },
          { atWord: 12, do: 'reveal', target: 'right' },
          { atWord: 16, do: 'focus', target: 'left' },
          { atWord: 17, do: 'win', target: 'left' },
          { atWord: 17, do: 'lose', target: 'right' },
          { atWord: 19, do: 'pill', text: 'Renting cheaper by ₹7 L' },
        ],
      }),
      anchor: { startWord: 0, endWord: 20 },
    },
    words: spokenWords(RENT_OR_BUY, 17).slice(0, 21),
  },
  {
    name: 'comparison-bars-actions',
    visual: spec('comparison-bars', {
      title: 'Monthly cost',
      unit: 'USD',
      items: [
        { label: 'Agency', value: 2000 },
        { label: 'Freelancer', value: 600 },
        { label: 'Our tool', value: 29, highlight: true },
      ],
      actions: [
        { atWord: 1, do: 'reveal', target: 'Agency' },
        { atWord: 2, do: 'reveal', target: 'Freelancer' },
        { atWord: 3, do: 'reveal', target: 'Our tool' },
        { atWord: 4, do: 'win', target: 'Our tool' },
        { atWord: 5, do: 'pill', text: '70x cheaper' },
      ],
    }),
    words: spokenWords('an agency freelancer or our tool wins', 4),
  },
  {
    name: 'short-list-actions',
    visual: spec('short-list', {
      title: 'What works',
      items: ['Hook fast', 'Cut pauses', 'Ask a question'],
      actions: [
        { atWord: 2, do: 'reveal', target: '2' },
        { atWord: 4, do: 'reveal', target: '3' },
        { atWord: 5, do: 'focus', target: '3' },
      ],
    }),
    words: spokenWords('hook fast cut pauses ask why', 4),
  },
  {
    name: 'steps-list-actions',
    visual: spec('steps-list', {
      title: 'Three steps',
      steps: ['Hook in one second', 'Cut every pause', 'End on a question'],
      actions: [
        { atWord: 2, do: 'reveal', target: '2' },
        { atWord: 4, do: 'reveal', target: '3' },
        { atWord: 5, do: 'win', target: '3' },
        { atWord: 5, do: 'pill', text: 'Takes ten minutes' },
      ],
    }),
    words: spokenWords('first hook then cut then end', 4),
  },
  {
    name: 'build-up-table',
    visual: {
      ...spec('build-up-table', {
        title: '₹1 crore buys…',
        columns: ['Mumbai', 'Pune'],
        rows: [
          { label: 'Flat size', cells: ['650 ft²', '1400 ft²'] },
          { label: 'Rent saved', cells: ['₹0', '₹4 L/yr'] },
          { label: 'Commute', cells: ['20 min', '45 min'] },
        ],
        actions: [
          { atWord: 3, do: 'reveal', target: '1.1' },
          { atWord: 4, do: 'reveal', target: '1.2' },
          { atWord: 6, do: 'reveal', target: '2.1' },
          { atWord: 7, do: 'reveal', target: '2.2' },
          { atWord: 9, do: 'reveal', target: '3.1' },
          { atWord: 10, do: 'reveal', target: '3.2' },
          { atWord: 11, do: 'win', target: '1.2' },
          { atWord: 11, do: 'pill', text: 'Pune: 2x the flat' },
        ],
      }),
      anchor: { startWord: 0, endWord: 15 },
    },
    words: spokenWords(
      'one crore buys six fifty in mumbai fourteen hundred in pune and twenty vs forty five',
      3,
    ),
  },
];
