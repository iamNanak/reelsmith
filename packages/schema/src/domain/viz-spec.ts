import { z } from 'zod';
import { WordAnchorSchema } from './anchor.js';

/**
 * Where a visual sits on the frame. Allowed modes come from the template's slot schema.
 * `split`: the visual fills the top half and the speaker's half-crop the bottom half, with
 * hard cuts in and out (9:16 and 1:1 only; other canvases show it full-screen).
 * `face-circle`: the visual fills the top, the speaker sits in a circle at the bottom, with hard
 * cuts like `split` (9:16 and 4:5 only; elsewhere it is drawn full-screen).
 * `top-card`: a card in the top third (the lower-plate's size) with the speaker full-frame below;
 * it falls back to lower-plate when it would touch the face.
 */
export const VizLayoutSchema = z.enum([
  'full-screen',
  'lower-plate',
  'behind-speaker',
  'split',
  'face-circle',
  'top-card',
]);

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
