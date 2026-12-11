import type { SourceToFrameAt } from './camera-view.js';
import type { FaceSample } from './face-path.js';
import type { StageFace } from './stage-layout.js';

const middle = (sorted: readonly number[], q: number) =>
  sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;

/**
 * Where the face sits on the camera frame over the reel, frame pixels: the median centre across,
 * a high top and a low bottom, so a stage places the speaker by their face. Undefined without one.
 */
export function stageFace(
  samples: readonly FaceSample[],
  toFrame: SourceToFrameAt,
): StageFace | undefined {
  const boxes = samples.flatMap(({ atMs, box }) => {
    if (box === undefined) return [];
    const a = toFrame({ x: box.x, y: box.y }, atMs);
    const b = toFrame({ x: box.x + box.w, y: box.y + box.h }, atMs);
    return a === undefined || b === undefined
      ? []
      : [{ cx: (a.x + b.x) / 2, top: a.y, bottom: b.y }];
  });
  if (boxes.length === 0) return undefined;
  const sorted = (pick: (b: (typeof boxes)[number]) => number) =>
    boxes.map(pick).sort((x, y) => x - y);
  return {
    cx: middle(
      sorted((b) => b.cx),
      0.5,
    ),
    top: middle(
      sorted((b) => b.top),
      0.1,
    ),
    bottom: middle(
      sorted((b) => b.bottom),
      0.9,
    ),
  };
}
