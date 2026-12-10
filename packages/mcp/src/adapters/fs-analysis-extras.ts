import { join } from 'node:path';
import { CUT_NOTES_FILE, CutNotesSchema, FACE_TRACK_FILE } from '@reelsmith/analyze';
import { FaceTrackSchema } from '@reelsmith/schema';
import type { WorkStore } from '../ports/work-store.port.js';
import { readJson } from './fs-atomic.js';

const SAFE_ID = /^[A-Za-z0-9._-]{1,128}$/;

type AnalysisExtras = Pick<WorkStore, 'loadCutNotes' | 'loadFaceTrack'>;

/**
 * Files analyze writes beside an analysis:
 *   <home>/.work/<analysisId>/cut-notes.json     why the suggested cuts are what they are
 *   <home>/.work/<analysisId>/face-track.json    the face per sampled frame
 * Missing or unreadable files read as undefined: both are optional.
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
  };
}
