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
  'sequence',
  'collage',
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
  'sequence',
  'collage',
];

/** Covering layouts that may run in the hook time: the opening split keeps the speaker in view. */
export const BROLL_HOOK_LAYOUTS: readonly BrollLayout[] = ['split-top'];

/** True when the layout waits until the hook card ends (decision 0014). */
export function brollWaitsForHook(layout: BrollLayout): boolean {
  return BROLL_COVERING_LAYOUTS.includes(layout) && !BROLL_HOOK_LAYOUTS.includes(layout);
}

/**
 * Pictures a layout takes in all (`path` plus `extraPaths`); absent means exactly one. A
 * split-top with more than one changes its top picture in turn (the opening split); a sequence
 * shows its pictures one at a time, full width; a collage shows 2 to 4 together in a grid.
 */
export const BROLL_PICTURE_COUNTS: Partial<Record<BrollLayout, { min: number; max: number }>> = {
  'split-top': { min: 1, max: 4 },
  sequence: { min: 2, max: 12 },
  collage: { min: 2, max: 4 },
};

/** The shortest hold of one picture in a run: under it a picture cannot be read. */
export const BROLL_MIN_HOLD_MS = 600;

/** A split-top's first picture changes by this time, so the opening moves within 2 s. */
export const BROLL_SPLIT_FIRST_CHANGE_MS = 2_000;

/** The most a B-roll picture may be blown up before it looks soft. */
export const BROLL_MAX_UPSCALE = 1.3;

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
  /** split-top and sequence: the pictures after `path`, shown in turn; collage: its other tiles. */
  extraPaths: z.array(AbsolutePathSchema).min(1).max(11).optional(),
  /**
   * With extraPaths: ms each picture holds, 600–5000; absent splits the window evenly. In a
   * collage: ms the outline rests on each tile; absent, no outline.
   */
  holdMs: z.number().int().min(600).max(5_000).optional(),
});

export type BrollItem = z.infer<typeof BrollItemSchema>;

/** One picture of an item and the key its media facts and decoded art are filed under. */
export interface BrollSource {
  readonly key: string;
  readonly path: string;
}

/** Every picture of an item: `path` under the item id, then each extra path under `id#n`. */
export function brollSources(item: Pick<BrollItem, 'id' | 'path' | 'extraPaths'>): BrollSource[] {
  const extra = (item.extraPaths ?? []).map((path, n) => ({
    key: `${item.id}#${String(n + 1)}`,
    path,
  }));
  return [{ key: item.id, path: item.path }, ...extra];
}
