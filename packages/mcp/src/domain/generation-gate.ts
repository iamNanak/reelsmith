import type { GenerationCost, GenerationStep } from '../ports/broll-generator.port.js';

/** Learned from gbro-collage-broll and omni-video-director (MIT): metaphor, still, video, each approved. */
export const GENERATION_GATES: readonly GenerationStep[] = ['metaphor', 'still', 'video'];

/** The next gate after an approved one; undefined after the video. */
export function nextGate(approved: GenerationStep | undefined): GenerationStep | undefined {
  if (approved === undefined) return 'metaphor';
  return GENERATION_GATES[GENERATION_GATES.indexOf(approved) + 1];
}

/** The line shown to the user before a paid call: provider, model, dollars, billing note. */
export function costLine(step: GenerationStep, cost: GenerationCost): string {
  const price = cost.usd === 0 ? 'free (no call)' : `about $${cost.usd.toFixed(2)}`;
  return `${step}: ${cost.provider} ${cost.model}, ${price}; ${cost.note}`;
}
