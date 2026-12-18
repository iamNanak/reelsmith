import { brollSources, type BrollItem, type PlanIssue } from '@reelsmith/schema';
import type { BrollMediaMap } from '../domain/broll-media.js';

const RUN_VIDEO_TEXT = {
  run: {
    message: 'pictures that take turns (extraPaths) must all be still pictures.',
    hint: 'Use a still from the clip, or give the clip its own B-roll item without extraPaths.',
  },
  collage: {
    message: 'collage tiles must be still pictures for now.',
    hint: 'Use a still from the clip, or give the clip its own B-roll item.',
  },
};

/**
 * A run (split-top or sequence with extraPaths) shows still pictures in turn, and a collage
 * shows its tiles together: a video clip is drawn only as a B-roll's single path, so one
 * anywhere in a run or a collage is an error.
 */
export function runVideos(item: BrollItem, at: number, media: BrollMediaMap): PlanIssue[] {
  const collage = item.layout === 'collage';
  if ((item.extraPaths ?? []).length === 0 && !collage) return [];
  const text = collage ? RUN_VIDEO_TEXT.collage : RUN_VIDEO_TEXT.run;
  return brollSources(item).flatMap((source, n) => {
    const found = Object.hasOwn(media, source.key) ? media[source.key] : undefined;
    if (found?.kind !== 'video') return [];
    const where = n === 0 ? 'path' : `extraPaths[${String(n - 1)}]`;
    return [
      {
        severity: 'error' as const,
        code: 'BROLL_VIDEO_IN_RUN',
        path: `broll[${String(at)}].${where}`,
        message: `B-roll "${item.id}" picture ${String(n + 1)} is a video clip; ${text.message}`,
        hint: text.hint,
      },
    ];
  });
}
