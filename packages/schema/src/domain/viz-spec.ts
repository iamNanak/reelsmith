import { z } from 'zod';
import { WordAnchorSchema } from './anchor.js';

/** Where a visual sits on the frame. Allowed modes come from the template's slot schema. */
export const VizLayoutSchema = z.enum(['full-screen', 'lower-plate', 'behind-speaker']);

/**
 * What the agent fills in for a data visual (packages/viz). In a plan it sits in
 * EditPlan.visuals with an id (VisualSchema). `data` is checked later against
 * the chosen template's own slot schema in packages/viz.
 */
export const VizSpecSchema = z.strictObject({
  template: z.string().min(1),
  anchor: WordAnchorSchema,
  layout: VizLayoutSchema,
  data: z.record(z.string(), z.unknown()),
  theme: z.string().min(1).default('style-default'),
});

export type VizSpec = z.infer<typeof VizSpecSchema>;
