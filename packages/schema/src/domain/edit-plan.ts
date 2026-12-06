import { z } from 'zod';
import { AudioPlanSchema } from './audio.js';
import { CanvasSchema } from './canvas.js';
import { CaptionsSchema } from './caption.js';
import { CutSchema } from './cut.js';
import { StyleSchema } from './style.js';
import { AbsolutePathSchema } from './text.js';

export const EDIT_PLAN_VERSION = 1;

/** The raw input, bound to the analysis run whose word indexes the plan uses. */
export const SourceSchema = z.strictObject({
  kind: z.literal('clip'),
  path: AbsolutePathSchema,
  analysisId: z.string().min(1),
});

/**
 * The structured plan the AI agent writes. A deterministic engine turns it,
 * plus designer templates, into pixels. Only the lead changes this file.
 * Within version 1, fields are only ever added as optional.
 */
export const EditPlanSchema = z.strictObject({
  version: z.literal(EDIT_PLAN_VERSION),
  source: SourceSchema,
  canvases: z.array(CanvasSchema).min(1),
  cuts: z.array(CutSchema).default([]),
  captions: CaptionsSchema.default({ enabled: true, emphasis: [], overrides: [] }),
  style: StyleSchema,
  audio: AudioPlanSchema.default({}),
});

export type EditPlanInput = z.input<typeof EditPlanSchema>;
export type EditPlan = z.output<typeof EditPlanSchema>;
