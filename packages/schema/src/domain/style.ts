import { z } from 'zod';
import { IdSchema } from './ids.js';

/**
 * The designer style and the slots the agent fills. `slots` is checked later against
 * the style's own slots.schema.json in packages/render, the same way VizSpec data is.
 * Example (Billboard): { featured: [{ id: 'f1', anchor: { startWord: 9, endWord: 9 } }] }
 */
export const StyleSchema = z.strictObject({
  id: IdSchema,
  slots: z.record(z.string(), z.unknown()).default({}),
  /** A saved clone style profile (StyleProfileSchema) to follow; see packages/clone. */
  profileId: IdSchema.optional(),
});

export type Style = z.infer<typeof StyleSchema>;
