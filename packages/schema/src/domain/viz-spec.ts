import { z } from 'zod';

/** Where a visual sits on the frame. Allowed modes come from the template's slot schema. */
export const VizLayoutSchema = z.enum(['full-screen', 'lower-plate', 'behind-speaker']);

/** Transcript word indexes the visual is timed to. */
export const WordAnchorSchema = z
  .object({
    startWord: z.number().int().nonnegative(),
    endWord: z.number().int().nonnegative(),
  })
  .refine((anchor) => anchor.endWord >= anchor.startWord, {
    error: 'endWord must not be before startWord',
  });

/**
 * What the agent fills in for a data visual. `data` is checked later against
 * the chosen template's own slot schema in packages/viz.
 */
export const VizSpecSchema = z.object({
  template: z.string().min(1),
  anchor: WordAnchorSchema,
  layout: VizLayoutSchema,
  data: z.record(z.string(), z.unknown()),
  theme: z.string().min(1).default('style-default'),
});

export type VizSpec = z.infer<typeof VizSpecSchema>;
