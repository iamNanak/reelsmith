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
  'sandwich',
  'grid',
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
  'sandwich',
  'grid',
];

/** Covering layouts that may still run in the hook time: the speaker stays in view between the pictures. */
export const BROLL_HOOK_LAYOUTS: readonly BrollLayout[] = ['sandwich'];

/** True when the layout waits until the hook card ends (decision 0014). */
export function brollWaitsForHook(layout: BrollLayout): boolean {
  return BROLL_COVERING_LAYOUTS.includes(layout) && !BROLL_HOOK_LAYOUTS.includes(layout);
}

/** Pictures a layout needs in all (`path` plus `extraPaths`); absent means exactly one. */
export const BROLL_PICTURE_COUNTS: Partial<Record<BrollLayout, { min: number; max: number }>> = {
  sandwich: { min: 2, max: 2 },
  grid: { min: 4, max: 12 },
};

/** Grid: how long each shot stays before the next swaps in, when `swapMs` is absent. */
export const BROLL_GRID_SWAP_MS = 250;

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
  /** Sandwich: the picture below the speaker. Grid: the 2nd to 12th shots, in order. */
  extraPaths: z.array(AbsolutePathSchema).min(1).max(11).optional(),
  /** Grid only: 4 cells (2×2) or 2 stacked (2×1); absent is 4. */
  cells: z.union([z.literal(2), z.literal(4)]).optional(),
  /** Grid only: ms each shot holds before the next swaps in, 150–350; absent is 250. */
  swapMs: z.number().int().min(150).max(350).optional(),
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
