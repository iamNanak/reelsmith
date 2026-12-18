import { spec, spokenWords, type ProofCase } from './proof-visuals.js';

/** Phase 3B proof case: comparison-bars items with pictures. Kept apart so the absent snapshot never reads it. */
export const P3_BARS_PROOF_CASES: ProofCase[] = [
  {
    name: 'comparison-bars-pictures',
    visual: spec('comparison-bars', {
      title: 'Monthly cost',
      unit: 'USD',
      items: [
        { label: 'Agency', value: 2000, image: 'icon:building-2' },
        { label: 'Freelancer', value: 600, image: 'emoji:💻' },
        { label: 'Our tool', value: 29, highlight: true, image: '/clips/our-tool.png' },
      ],
    }),
    words: spokenWords('agency freelancer or our tool cost', 5),
  },
];
