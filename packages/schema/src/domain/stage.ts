import { z } from 'zod';
import { WordAnchorSchema } from './anchor.js';
import { IdSchema } from './ids.js';

/** Where the speaker stands on a stage: bottom centre, bottom right or bottom left. */
export const STAGE_POSITIONS = ['center', 'right', 'left'] as const;

/** At most this many stages in one plan. */
export const STAGE_MAX_ITEMS = 80;

const StageSpeakerSchema = z.strictObject({
  position: z.enum(STAGE_POSITIONS),
  /** The speaker's width as a share of the frame width. */
  scale: z.number().min(0.3).max(1),
});

/**
 * A stage over chosen spoken words: the speaker cut out (person mask) over a plain backdrop,
 * with room above for a visual and the captions. Optional fields are never defaulted here, so
 * a plan id does not change; absent lets the engine choose.
 */
export const StageSchema = z.strictObject({
  id: IdSchema,
  anchor: WordAnchorSchema,
  /** Absent: the engine varies it from stage to stage. */
  speaker: StageSpeakerSchema.optional(),
  /**
   * `white` (or absent): plain white. Opt-in blurs: `broll`, the nearest B-roll picture blurred
   * and darkened (else the speaker's own frame); `speaker`, the speaker's own frame blurred.
   */
  backdrop: z.enum(['white', 'broll', 'speaker']).optional(),
});

export type Stage = z.infer<typeof StageSchema>;
export type StagePosition = (typeof STAGE_POSITIONS)[number];
