import { z } from 'zod';

const StepSchema = z.strictObject({
  atWord: z.number().int().nonnegative(),
  do: z.enum(['reveal', 'focus', 'win', 'lose', 'pill', 'title']),
  target: z.string().max(24).optional(),
  text: z.string().max(40).optional(),
});

/** One beat of a visual that fires when a spoken word is reached. */
export type Step = z.infer<typeof StepSchema>;

/** Optional word-driven steps for a visual's data (at most 12). */
export const stepsSlot = z.array(StepSchema).max(12).optional();
