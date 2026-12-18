import { spec, spokenWords, type ProofCase } from './proof-visuals.js';

/** Phase 3B proof cases (object pictures). Kept apart so the absent snapshot never reads them. */
export const P3_PROOF_CASES: ProofCase[] = [
  {
    name: 'versus-pictures',
    visual: spec('versus', {
      title: 'Coffee or tea?',
      left: { label: 'Coffee', points: ['Fast', 'Strong'], image: '/tmp/proof/cup.png' },
      right: { label: 'Tea', points: ['Calm', 'Cheap'], image: 'icon:coffee' },
    }),
    words: spokenWords('coffee or tea one is fast the other is calm', 5),
  },
];
