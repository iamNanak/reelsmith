import { brollSources, type BrollItem, type PlanIssue } from '@reelsmith/schema';
import type { BrollMediaMap } from '../domain/broll-media.js';

/**
 * A run (split-top or sequence with extraPaths) shows still pictures in turn: a video clip is
 * drawn only as a B-roll's single path or a collage tile, so one anywhere in a run is an error.
 */
export function runVideos(item: BrollItem, at: number, media: BrollMediaMap): PlanIssue[] {
  if ((item.extraPaths ?? []).length === 0 || item.layout === 'collage') return [];
  return brollSources(item).flatMap((source, n) => {
    const found = Object.hasOwn(media, source.key) ? media[source.key] : undefined;
    if (found?.kind !== 'video') return [];
    const where = n === 0 ? 'path' : `extraPaths[${String(n - 1)}]`;
    return [
      {
        severity: 'error' as const,
        code: 'BROLL_VIDEO_IN_RUN',
        path: `broll[${String(at)}].${where}`,
        message: `B-roll "${item.id}" picture ${String(n + 1)} is a video clip; pictures that take turns (extraPaths) must all be still pictures.`,
        hint: 'Use a still from the clip, or give the clip its own B-roll item without extraPaths.',
      },
    ];
  });
}
