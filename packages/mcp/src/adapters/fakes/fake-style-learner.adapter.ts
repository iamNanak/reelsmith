import { err, ok, STYLE_PROFILE_VERSION, type PlanIssue } from '@reelsmith/schema';
import type { StyleLearner } from '../../ports/style-learner.port.js';
import { missingFile } from './fake-engine.adapter.js';

const MIN_REELS = 3;
const MAX_REELS = 5;

async function fileIssues(files: readonly string[]): Promise<PlanIssue[]> {
  const issues: PlanIssue[] = [];
  if (files.length < MIN_REELS || files.length > MAX_REELS) {
    const message = `Give 3–5 reels; ${String(files.length)} were given.`;
    issues.push({ severity: 'error', code: 'NEED_3_TO_5_REELS', path: 'files', message });
  }
  for (const [i, path] of files.entries()) {
    const missing = await missingFile(path);
    if (missing !== undefined) {
      const at = `files[${String(i)}]`;
      issues.push({ severity: 'error', code: missing.code, path: at, message: missing.message });
    }
  }
  return issues;
}

/**
 * Learns the same made-up profile from any 3–5 files that exist, as clone would shape it:
 * fewer or more reels, or a missing file, come back as issues. Never decodes anything.
 */
export function createFakeStyleLearner(): StyleLearner {
  return {
    learn: async (req) => {
      const issues = await fileIssues(req.files);
      if (issues.length > 0) {
        return err(issues);
      }
      return ok({
        profile: {
          version: STYLE_PROFILE_VERSION,
          id: req.id,
          name: req.name,
          reels: req.files.length,
          cuts: { perMinute: 24, medianShotMs: 2_300 },
          captions: { yFraction: 0.62, case: 'upper', wordsPerLine: 3 },
          music: { present: true, bpm: 120 },
        },
        warnings: [],
        reels: req.files.map((path) => ({
          path,
          durationMs: 30_000,
          cuts: 12,
          cutsPerMinute: 24,
          captionFrames: 20,
          bpm: 120,
        })),
      });
    },
  };
}
