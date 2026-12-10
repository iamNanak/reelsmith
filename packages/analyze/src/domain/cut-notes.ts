import { CutSchema, TimeRangeSchema, type Cut } from '@reelsmith/schema';
import { z } from 'zod';
import type { TakeGroup } from './best-takes.js';
import type { RestartNote } from './hidden-restarts.js';

/** Why the suggested cuts are what they are, saved next to the analysis. */
export const CUT_NOTES_FILE = 'cut-notes.json';

const AttemptNoteSchema = z.strictObject({
  range: TimeRangeSchema,
  text: z.string(),
  flaws: z.array(z.string()),
  kept: z.boolean(),
});

export const CutNotesSchema = z.strictObject({
  version: z.literal(1),
  /** Sentences said more than once, and which take is kept. */
  takes: z.array(z.strictObject({ reason: z.string(), attempts: z.array(AttemptNoteSchema) })),
  /** Hidden restarts, restarts across cuts and long words from the re-transcription check. */
  restarts: z.array(
    z.strictObject({
      kind: z.enum(['restart', 'restart-across-pieces', 'long-word']),
      atMs: z.number(),
      text: z.string(),
      cut: TimeRangeSchema.optional(),
    }),
  ),
  /** Optional pace cuts (pauses over 0.26 s down to 0.18 s); not in suggestedCuts. */
  tighten: z.array(CutSchema),
  /** Voice threshold used for edges, pauses and parts; absent when the audio was not read. */
  voiceThresholdDb: z.number().optional(),
  /** Cut edges the voice moved. */
  edgesMoved: z.number().int().nonnegative(),
  /** Parts of kept speech the hidden-restart check transcribed on their own. */
  restartPartsHeard: z.number().int().nonnegative().optional(),
  /** Why the hidden-restart check did not run, when it did not. */
  restartCheckSkipped: z.string().optional(),
});

export type CutNotes = z.infer<typeof CutNotesSchema>;

export interface CutNotesInput {
  readonly takes: readonly TakeGroup[];
  readonly restarts?: readonly RestartNote[];
  readonly tighten?: readonly Cut[];
  readonly voiceThresholdDb?: number;
  readonly edgesMoved?: number;
  readonly restartPartsHeard?: number;
  readonly restartCheckSkipped?: string;
}

export function cutNotes(input: CutNotesInput): CutNotes {
  return {
    version: 1,
    takes: input.takes.map((group) => ({
      reason: group.reason,
      attempts: group.attempts.map((attempt, k) => ({
        range: attempt.range,
        text: attempt.text,
        flaws: [...attempt.flaws],
        kept: k === group.keep,
      })),
    })),
    restarts: (input.restarts ?? []).map((note) => ({ ...note })),
    tighten: [...(input.tighten ?? [])],
    ...(input.voiceThresholdDb === undefined ? {} : { voiceThresholdDb: input.voiceThresholdDb }),
    edgesMoved: input.edgesMoved ?? 0,
    ...(input.restartPartsHeard === undefined
      ? {}
      : { restartPartsHeard: input.restartPartsHeard }),
    ...(input.restartCheckSkipped === undefined
      ? {}
      : { restartCheckSkipped: input.restartCheckSkipped }),
  };
}
