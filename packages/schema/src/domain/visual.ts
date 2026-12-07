import type { z } from 'zod';
import { IdSchema } from './ids.js';
import { VizSpecSchema } from './viz-spec.js';

/** A data visual placed in the plan: a VizSpec plus a stable id, so edits and undo can find it. */
export const VisualSchema = VizSpecSchema.extend({ id: IdSchema });

export type Visual = z.infer<typeof VisualSchema>;
