import { z } from 'zod';
import { IdSchema } from './ids.js';
import { TimeRangeSchema } from './time.js';

/** Where a move points: the tracked face, or a fixed point as fractions of the source frame. */
export const CameraTargetSchema = z.union([
  z.literal('face'),
  z.strictObject({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
  }),
]);

/** Short accents on one spoken moment; they may run on top of a punch-in or a zoom. */
export const ACCENT_KINDS = ['punch', 'hit'] as const;
export type AccentKind = (typeof ACCENT_KINDS)[number];

/** Peak scale per accent kind: the allowed range and the default when the plan gives none. */
export const ACCENT_SCALES: Readonly<
  Record<AccentKind, { min: number; max: number; default: number }>
> = {
  punch: { min: 1.02, max: 1.08, default: 1.04 },
  hit: { min: 1.02, max: 1.12, default: 1.06 },
};

/** An accent lasts from its moment until its effect is fully over: 200 to 1500 ms. */
export const ACCENT_LENGTH_MS = { min: 200, max: 1500 } as const;

/** A punch eases in over the 120 ms before its moment. */
export const PUNCH_LEAD_MS = 120;

export function isAccentKind(kind: string): kind is AccentKind {
  return (ACCENT_KINDS as readonly string[]).includes(kind);
}

/** The scale a move gets when the plan gives none: per accent kind, else 1.15. */
function defaultScale(kind: string): number {
  return isAccentKind(kind) ? ACCENT_SCALES[kind].default : 1.15;
}

/**
 * One camera move over a stretch of SOURCE time. `punch-in` jumps to `scale` at the start;
 * `zoom` eases to it across the range. Both return to 1 at the end of the range.
 * The accents `punch` and `hit` treat `range.startMs` as the stressed moment (a punch eases in
 * over the 120 ms before it, a hit is there at once) and decay back to 1 by `range.endMs`.
 * `scale` defaults by kind: 1.15 for punch-in and zoom, 1.04 for a punch, 1.06 for a hit.
 */
export const CameraMoveSchema = z
  .strictObject({
    id: IdSchema,
    range: TimeRangeSchema,
    kind: z.enum(['punch-in', 'zoom', ...ACCENT_KINDS]).default('punch-in'),
    target: CameraTargetSchema.default('face'),
    scale: z.number().min(1).max(2).optional(),
  })
  .transform((move) => ({ ...move, scale: move.scale ?? defaultScale(move.kind) }));

/** Camera moves, sorted by start and never overlapping (checked in plan-shape rules). */
export const CameraSchema = z.strictObject({
  moves: z.array(CameraMoveSchema).default([]),
});

export type CameraMove = z.infer<typeof CameraMoveSchema>;
export type Camera = z.infer<typeof CameraSchema>;
