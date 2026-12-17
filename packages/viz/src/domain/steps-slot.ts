import { z } from 'zod';

const ActionSchema = z.strictObject({
  atWord: z.number().int().nonnegative(),
  do: z.enum(['reveal', 'focus', 'win', 'lose', 'pill', 'title']),
  target: z.string().max(24).optional(),
  text: z.string().max(40).optional(),
});

/** One beat of a visual that fires when a spoken word is reached. */
export type VisualAction = z.infer<typeof ActionSchema>;

/** Optional word-driven actions for a visual's `data.actions` (at most 12). */
export const actionsSlot = z.array(ActionSchema).max(12).optional();
