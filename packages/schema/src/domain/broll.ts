import { z } from 'zod';
import { WordAnchorSchema } from './anchor.js';
import { IdSchema } from './ids.js';
import { AbsolutePathSchema } from './text.js';
import { MillisecondsSchema } from './time.js';

/** Where a B-roll picture goes on the reel. The engine draws it; the agent only picks. */
export const BROLL_LAYOUTS = [
  'full',
  'fit',
  'card',
  'overlay',
  'split-top',
  'split-bottom',
  'cutout',
] as const;

export const BrollLayoutSchema = z.enum(BROLL_LAYOUTS);
export type BrollLayout = z.infer<typeof BrollLayoutSchema>;

/** At most this many B-roll items in one plan. */
export const BROLL_MAX_ITEMS = 40;

/** A B-roll window shorter than this (after cuts) is an error: too brief to read. */
export const BROLL_MIN_MS = 600;

/** Layouts that cover the speaker, so they wait until the hook ends (decision 0014). */
export const BROLL_COVERING_LAYOUTS: readonly BrollLayout[] = [
  'full',
  'fit',
  'split-top',
  'split-bottom',
  'cutout',
];

const FocusSchema = z.strictObject({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});

/**
 * The user's own picture shown over chosen spoken words (decision 0014). Optional fields are
 * never defaulted here: a default would be written into the plan and change every plan id.
 * `transition` and `sound` are ids owned by the style and the SFX library, so an unknown id is
 * a warning downstream, not a schema error.
 */
export const BrollItemSchema = z.strictObject({
  id: IdSchema,
  path: AbsolutePathSchema,
  anchor: WordAnchorSchema,
  layout: BrollLayoutSchema,
  /** Video only (Part B): where in the clip to start. */
  trimStartMs: MillisecondsSchema.optional(),
  /** Crop centre, 0..1, for layouts that crop. */
  focus: FocusSchema.optional(),
  /** Overlay only: `auto` (or absent) lets the engine pick. */
  position: z.enum(['auto', 'upper', 'lower']).optional(),
  /** A transition id of the style; absent means the style default. */
  transition: IdSchema.optional(),
  /** An SFX id, or "none"; absent means the style default. */
  sound: IdSchema.optional(),
});

export type BrollItem = z.infer<typeof BrollItemSchema>;
