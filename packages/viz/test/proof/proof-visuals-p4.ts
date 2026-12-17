import { spec, spokenWords, type ProofCase } from './proof-visuals.js';

/** Phase 4 proof cases, one per new template. Kept apart so the absent snapshot never reads them. */
export const P4_PROOF_CASES: ProofCase[] = [
  {
    name: 'quote-card',
    visual: spec('quote-card', {
      quote: 'Ship small. Ship daily. Let users tell you what is next.',
      author: 'A founder',
    }),
    words: spokenWords('my favourite advice ship small ship daily', 6),
  },
];
