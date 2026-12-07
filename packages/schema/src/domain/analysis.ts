import { z } from 'zod';
import { CutSchema } from './cut.js';
import { FrameRateSchema } from './frame-rate.js';
import { AbsolutePathSchema } from './text.js';
import { MillisecondsSchema, TimeRangeSchema } from './time.js';

export const ANALYSIS_VERSION = 1;

export const MediaInfoSchema = z.strictObject({
  path: AbsolutePathSchema,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  sizeBytes: z.number().int().positive(),
  durationMs: z.number().int().positive(),
  /** Display size, after applying rotation metadata. */
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  /** Average frame rate; phones often record variable frame rate (isVfr). */
  fps: z.number().positive(),
  /**
   * The exact frame grid every stage uses (from chooseFrameRate). Optional so analyses
   * written before it existed still parse; analyze always writes it.
   */
  frameRate: FrameRateSchema.optional(),
  isVfr: z.boolean(),
  hasAudio: z.boolean(),
  colour: z.strictObject({ transfer: z.enum(['sdr', 'hlg', 'pq']) }),
});

/** One transcript word. `i` is its index, which plans use as a word anchor. */
export const TranscriptWordSchema = z.strictObject({
  i: z.number().int().nonnegative(),
  text: z.string().min(1),
  range: TimeRangeSchema,
  confidence: z.number().min(0).max(1),
  filler: z.boolean(),
});

/**
 * Plans point at words by index, so words[i].i must equal i, and words must be in time
 * order without overlapping (a word ends at or before the next one starts).
 */
export const TranscriptSchema = z
  .strictObject({
    /** BCP-47 tag, for example "en", "hi" or "hi-Latn" for romanised Hindi. */
    language: z.string().min(2),
    model: z.string().min(1),
    words: z.array(TranscriptWordSchema),
  })
  .superRefine(({ words }, ctx) => {
    words.forEach((word, i) => {
      if (word.i !== i) {
        ctx.addIssue({ code: 'custom', path: ['words', i, 'i'], message: `must be ${String(i)}` });
      }
      const previous = words[i - 1];
      if (previous !== undefined && word.range.startMs < previous.range.endMs) {
        ctx.addIssue({
          code: 'custom',
          path: ['words', i, 'range', 'startMs'],
          message: 'words must be in time order and must not overlap',
        });
      }
    });
  });

/** Output of the analyze tool, shared by analyze, mcp, render, encode and golden tests. */
export const AnalysisSchema = z.strictObject({
  version: z.literal(ANALYSIS_VERSION),
  id: z.string().min(1),
  createdAt: z.iso.datetime(),
  media: MediaInfoSchema,
  transcript: TranscriptSchema,
  /** Voice-activity segments, sorted. */
  speech: z.array(TimeRangeSchema),
  /** Proposed cuts, already padded, sorted and non-overlapping. */
  suggestedCuts: z.array(CutSchema),
  stills: z.array(z.strictObject({ atMs: MillisecondsSchema, path: AbsolutePathSchema })),
  masks: z.strictObject({ person: z.enum(['none', 'ready', 'unavailable']) }),
  /** Phase 2, optional: face track for camera moves, saved as face-track.json (FaceTrackSchema). */
  faces: z.enum(['none', 'ready', 'unavailable']).optional(),
});

export type AnalysisInput = z.input<typeof AnalysisSchema>;
export type Analysis = z.output<typeof AnalysisSchema>;
export type TranscriptWord = z.output<typeof TranscriptWordSchema>;
