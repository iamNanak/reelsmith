import { z } from 'zod';
import { FrameRateSchema } from './frame-rate.js';
import { AbsolutePathSchema } from './text.js';
import { MillisecondsSchema } from './time.js';

const spanInOrder = {
  check: (span: { startMs: number; endMs: number }) => span.endMs >= span.startMs,
  message: { error: 'endMs must not be before startMs' },
};

/** When a caption word was highlighted, in OUTPUT time. Golden tests check these. */
const CaptionEventSchema = z
  .strictObject({
    word: z.number().int().nonnegative(),
    text: z.string().min(1),
    startMs: MillisecondsSchema,
    endMs: MillisecondsSchema,
  })
  .refine(spanInOrder.check, spanInOrder.message);

/** When a style cue (e.g. a Billboard featured word) was on screen, in OUTPUT time. */
const CueEventSchema = z
  .strictObject({
    slot: z.string().min(1),
    id: z.string().min(1),
    startMs: MillisecondsSchema,
    endMs: MillisecondsSchema,
  })
  .refine(spanInOrder.check, spanInOrder.message);

const IssueSchema = z.strictObject({
  severity: z.enum(['error', 'warning']),
  code: z.string().min(1),
  path: z.string(),
  message: z.string(),
  hint: z.string().optional(),
});

/** What a finished render did. Written next to the MP4 and read by golden tests and `look`. */
export const RenderReportSchema = z.strictObject({
  version: z.literal(1),
  outputPath: AbsolutePathSchema,
  durationMs: MillisecondsSchema,
  frameRate: FrameRateSchema,
  frames: z.number().int().nonnegative(),
  captionEvents: z.array(CaptionEventSchema),
  cueEvents: z.array(CueEventSchema),
  /** Wall-clock time per stage, e.g. { render: 41000, encode: 41200 }. */
  stageMs: z.record(z.string(), z.number().nonnegative()),
  /** Warnings raised while rendering (errors stop the render instead). */
  issues: z.array(IssueSchema),
});

export type RenderReport = z.infer<typeof RenderReportSchema>;
