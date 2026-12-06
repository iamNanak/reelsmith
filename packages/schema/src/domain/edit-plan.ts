import { z } from 'zod';
import { AudioPlanSchema } from './audio.js';
import { CameraMoveSchema } from './camera.js';
import { CanvasSchema } from './canvas.js';
import { CaptionTrackSchema } from './caption.js';
import { CutSchema } from './cut.js';
import { VizSpecSchema } from './viz-spec.js';

export const EDIT_PLAN_VERSION = 1;

/** The raw input. A no-footage story video has a script instead of a file. */
export const SourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('clip'), path: z.string().min(1) }),
  z.object({ kind: z.literal('script'), text: z.string().min(1) }),
]);

/**
 * The structured plan the AI agent writes. A deterministic engine turns it,
 * plus designer templates, into pixels. Only the lead changes this file.
 */
export const EditPlanSchema = z.object({
  version: z.literal(EDIT_PLAN_VERSION),
  source: SourceSchema,
  styleId: z.string().min(1),
  canvases: z.array(CanvasSchema).min(1),
  cuts: z.array(CutSchema).default([]),
  captions: CaptionTrackSchema.optional(),
  visuals: z.array(VizSpecSchema).default([]),
  camera: z.array(CameraMoveSchema).default([]),
  audio: AudioPlanSchema.default({ effects: [] }),
});

export type EditPlanInput = z.input<typeof EditPlanSchema>;
export type EditPlan = z.output<typeof EditPlanSchema>;
