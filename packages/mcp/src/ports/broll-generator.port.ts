import type { EngineError, Result } from '@reelsmith/schema';

/** The three gates of generated B-roll; each is approved by the user before the next runs. */
export type GenerationStep = 'metaphor' | 'still' | 'video';

interface GenerationRequest {
  readonly step: GenerationStep;
  /** Gate 1's approved one-line visual metaphor (free text, no call made). */
  readonly metaphor: string;
  /** Gate 2's approved still, for the video step. */
  readonly stillPath?: string;
  readonly seconds?: number;
}

/** What a call would cost, shown to the user before any paid call. */
export interface GenerationCost {
  readonly provider: string;
  readonly model: string;
  readonly usd: number;
  /** "billed on submit", "refunded on failure"… */
  readonly note: string;
}

/**
 * AI B-roll (paid image and video models). OFF: only a fake exists and the director never
 * picks the `generate` route; wiring a real provider needs the user's decision and a key.
 * Error codes: GENERATION_OFF, GENERATION_NOT_APPROVED.
 */
export interface BrollGenerator {
  estimate(req: GenerationRequest): GenerationCost;
  generate(
    req: GenerationRequest & { readonly approvedCostUsd: number },
  ): Promise<Result<{ readonly path: string }, EngineError>>;
}
