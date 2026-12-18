import { spec, spokenWords, type ProofCase } from './proof-visuals.js';

/** Phase 3B proof case: a short list whose items carry pictures. Kept apart so the absent snapshot never reads it. */
export const P3_LIST_PROOF_CASES: ProofCase[] = [
  {
    name: 'short-list-pictures',
    visual: spec('short-list', {
      title: 'Morning kit',
      items: [
        { text: 'Coffee', image: 'emoji:☕' },
        { text: 'Launch plan', image: 'icon:rocket' },
        'Deep work',
        { text: 'Walk', image: 'emoji:🔥' },
      ],
    }),
    words: spokenWords('coffee then launch plan then deep work and a walk', 0),
  },
];
