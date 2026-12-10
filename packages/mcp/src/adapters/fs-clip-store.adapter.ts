import { join } from 'node:path';
import { engineError, err, ok } from '@reelsmith/schema';
import { z } from 'zod';
import { CLIP_LENGTHS } from '../domain/clip-lengths.js';
import type { ClipsFile, CoverInfo } from '../domain/clip-record.js';
import { isInside, normalizePath } from '../domain/resolve-user-path.js';
import type { ClipStore } from '../ports/clip-store.port.js';
import { readJson, writeFileAtomic } from './fs-atomic.js';

/** Analysis ids and plan ids end up in file names, so only safe characters are accepted. */
const SAFE_ID = /^[A-Za-z0-9._-]{1,128}$/;

const GradeSchema = z.object({
  points: z.number().optional(),
  grade: z.string(),
  reason: z.string(),
});

const ClipRecordSchema = z.object({
  id: z.string(),
  startWord: z.number().int(),
  endWord: z.number().int(),
  startMs: z.number(),
  endMs: z.number(),
  score: z.number(),
  grades: z.object({
    hook: GradeSchema,
    flow: GradeSchema,
    value: GradeSchema,
    trend: GradeSchema,
  }),
  rank: z.number(),
  text: z.string(),
  length: z.enum(CLIP_LENGTHS),
  prompt: z.string().optional(),
  shots: z.array(z.number().int()),
  title: z.string().optional(),
  description: z.string().optional(),
  hashtags: z.array(z.string()).optional(),
  scenes: z.record(z.string(), z.string()).optional(),
  agentRank: z.number().int().optional(),
});

const ClipsFileSchema = z.object({ version: z.literal(1), clips: z.array(ClipRecordSchema) });

const CoverSchema = z.object({ keyframeMs: z.number(), title: z.string().optional() });
const CoversSchema = z.record(z.string(), CoverSchema);

/**
 * Layout under REELSMITH_HOME:
 *   <home>/.work/<analysisId>/clips.json    clips found by find_clips, with the agent's notes
 *   <home>/.work/<analysisId>/covers.json   planId → the cover to make when that plan renders
 *   <home>/<reel> cover.jpg                 the cover beside its reel
 */
export function createFsClipStore(home: string): ClipStore {
  const reelsDir = normalizePath(home);
  const workDir = join(reelsDir, '.work');
  const fileIn = (id: string, name: string) => join(workDir, id, name);
  const loadCovers = async (id: string) => {
    const parsed = CoversSchema.safeParse(await readJson(fileIn(id, 'covers.json')));
    return parsed.success ? parsed.data : {};
  };
  return {
    loadClips: async (id) => {
      if (!SAFE_ID.test(id)) return undefined;
      const parsed = ClipsFileSchema.safeParse(await readJson(fileIn(id, 'clips.json')));
      return parsed.success ? (parsed.data as ClipsFile) : undefined;
    },
    saveClips: (id, file) =>
      writeFileAtomic(fileIn(id, 'clips.json'), JSON.stringify(file, null, 2)),
    saveCover: async ({ analysisId, planId, cover }) => {
      const covers: Record<string, CoverInfo> = {
        ...(await loadCovers(analysisId)),
        [planId]: cover,
      };
      await writeFileAtomic(fileIn(analysisId, 'covers.json'), JSON.stringify(covers, null, 2));
    },
    loadCover: async ({ analysisId, planId }) =>
      SAFE_ID.test(analysisId) ? (await loadCovers(analysisId))[planId] : undefined,
    writeImage: async (path, jpeg) => {
      if (!isInside(normalizePath(path), reelsDir)) {
        return err(
          engineError(
            'PATH_OUTSIDE_HOME',
            `"${path}" is outside the Reelsmith folder, so nothing was written.`,
            'Reelsmith only writes inside REELSMITH_HOME.',
          ),
        );
      }
      await writeFileAtomic(path, jpeg);
      return ok(undefined);
    },
  };
}
