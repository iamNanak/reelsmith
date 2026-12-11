import { z } from 'zod';
import { AudioPlanSchema } from './audio.js';
import { BROLL_MAX_ITEMS, BrollItemSchema } from './broll.js';
import { CameraSchema } from './camera.js';
import { CanvasSchema } from './canvas.js';
import { CaptionsSchema } from './caption.js';
import { CutSchema } from './cut.js';
import { GradeSchema } from './grade.js';
import { STAGE_MAX_ITEMS, StageSchema } from './stage.js';
import { StyleSchema } from './style.js';
import { AbsolutePathSchema } from './text.js';
import { VisualSchema } from './visual.js';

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
  captions: CaptionsSchema.default({ enabled: true, emphasis: [], overrides: [], replace: [] }),
  style: StyleSchema,
  audio: AudioPlanSchema.default({}),
  /** Phase 2, optional: data visuals, camera moves and a colour look. See decision 0007. */
  visuals: z.array(VisualSchema).optional(),
  /** The user's own pictures over spoken words, optional within v1. See decision 0014. */
  broll: z.array(BrollItemSchema).max(BROLL_MAX_ITEMS).optional(),
  /** Stages: the speaker cut out over a blurred backdrop, optional within v1. */
  stages: z.array(StageSchema).max(STAGE_MAX_ITEMS).optional(),
  camera: CameraSchema.optional(),
  grade: GradeSchema.optional(),
  /**
   * How the source is cropped when the canvas is narrower (or shorter) than the clip:
   * `face` follows the speaker's face (auto-reframe) and falls back to the centre crop with a
   * warning when there is no usable face track; `center` always takes the fixed centre crop.
   * Absent means `face`, today's behaviour, so v1 plans are unchanged. See decision 0007.
   */
  reframe: z.enum(['face', 'center']).optional(),
});

export type EditPlanInput = z.input<typeof EditPlanSchema>;
export type EditPlan = z.output<typeof EditPlanSchema>;
