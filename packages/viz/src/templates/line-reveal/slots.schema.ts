import { z } from 'zod';
import { numberSlot, titleSlot, unitSlot } from '../../domain/slots.js';

export const LineRevealSlots = z.strictObject({
  title: titleSlot,
  /** Unit of the y values, shown on the end value ("$", "%", "users"). */
  unit: unitSlot,
  /** The series in x order (years, months as numbers, days). */
  points: z
    .array(z.strictObject({ x: numberSlot, y: numberSlot }))
    .min(2, { error: 'a line needs at least 2 points' })
    .max(24, { error: 'at most 24 points stay readable' })
    .refine((points) => points.every((p, i) => i === 0 || p.x > (points[i - 1]?.x ?? -Infinity)), {
      error: 'points must be in increasing x order',
    }),
});

export type LineRevealData = z.output<typeof LineRevealSlots>;
