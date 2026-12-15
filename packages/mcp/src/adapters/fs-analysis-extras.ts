import { join } from 'node:path';
import { CUT_NOTES_FILE, CutNotesSchema, FACE_TRACK_FILE } from '@reelsmith/analyze';
import { FaceTrackSchema } from '@reelsmith/schema';
import { z } from 'zod';
import type { WorkStore } from '../ports/work-store.port.js';
import { readJson, writeFileAtomic } from './fs-atomic.js';

const SAFE_ID = /^[A-Za-z0-9._-]{1,128}$/;

const BURNED_CAPTIONS_FILE = 'burned-captions.json';

const BurnedCaptionsSchema = z.object({
  version: z.literal(1),
  status: z.literal('checked'),
  found: z.boolean(),
  centerFraction: z.number().min(0).max(1),
  hitRatio: z.number().min(0).max(1),
  framesSampled: z.number().int().nonnegative(),
  changeScore: z.number().min(0).max(1),
});

const UnknownSchema = z.object({
  version: z.literal(1),
  status: z.literal('unknown'),
  reason: z.string(),
});

type AnalysisExtras = Pick<
  WorkStore,
  'loadCutNotes' | 'loadFaceTrack' | 'loadBurnedCaptions' | 'saveBurnedCaptions'
>;

/**
 * Files beside an analysis:
 *   <home>/.work/<analysisId>/cut-notes.json        why the suggested cuts are what they are
 *   <home>/.work/<analysisId>/face-track.json       the face per sampled frame
 *   <home>/.work/<analysisId>/burned-captions.json  subtitles already in the picture (plan check)
 * Missing or unreadable files read as undefined: all are optional.
 */
export function createFsAnalysisExtras(workDir: string): AnalysisExtras {
  const read = async (id: string, file: string): Promise<unknown> =>
    SAFE_ID.test(id) ? readJson(join(workDir, id, file)) : undefined;
  return {
    loadCutNotes: async (id) => {
      const parsed = CutNotesSchema.safeParse(await read(id, CUT_NOTES_FILE));
      return parsed.success ? parsed.data : undefined;
    },
    loadFaceTrack: async (id) => {
      const parsed = FaceTrackSchema.safeParse(await read(id, FACE_TRACK_FILE));
      return parsed.success ? parsed.data : undefined;
    },
    loadBurnedCaptions: async (id) => {
      const raw = await read(id, BURNED_CAPTIONS_FILE);
      const unknown = UnknownSchema.safeParse(raw);
      if (unknown.success) return { status: 'unknown', reason: unknown.data.reason };
      const parsed = BurnedCaptionsSchema.safeParse(raw);
      if (!parsed.success) return undefined;
      const { found, centerFraction, hitRatio, framesSampled, changeScore } = parsed.data;
      return { found, centerFraction, hitRatio, framesSampled, changeScore };
    },
    saveBurnedCaptions: async (id, saved) => {
      if (!SAFE_ID.test(id)) return;
      const record = 'found' in saved ? { status: 'checked', ...saved } : saved;
      const file = join(workDir, id, BURNED_CAPTIONS_FILE);
      await writeFileAtomic(file, JSON.stringify({ version: 1, ...record }, null, 2));
    },
  };
}
