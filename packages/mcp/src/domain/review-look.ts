import type { RenderReport } from '@reelsmith/schema';
import { MAX_LOOK_FRAMES } from './look.js';

/**
 * The review round after a render (the edit_reel loop): exact look times for the first frame and
 * the middle of every style cue, so the agent checks each big word on the real frames. Pure.
 */
export const REVIEW_CHECKS =
  'for each frame check: the head does not hide the word, it reads on its background, it lands on its spoken word (±0.1 s), it makes sense without the captions, names are spelled right';

export const REVIEW_ROUNDS =
  'Fix what fails with revise, render again and look at the same times; stop after 2 review rounds and tell the user what is left.';

/** 0 ms plus each non-hook cue's middle, in order, once each, split into look-sized batches. */
export function reviewLookTimes(report: RenderReport): number[][] {
  const middles = report.cueEvents
    .filter((event) => event.slot !== 'hook')
    .map((event) => Math.round((event.startMs + event.endMs) / 2));
  const times = [...new Set([0, ...middles])].sort((a, b) => a - b);
  const batches: number[][] = [];
  for (let k = 0; k < times.length; k += MAX_LOOK_FRAMES) {
    batches.push(times.slice(k, k + MAX_LOOK_FRAMES));
  }
  return batches;
}

/** The render reply's review lines; none when the reel has no style cues. */
export function reviewRenderLook(report: RenderReport | undefined): string[] {
  if (report === undefined) return [];
  const batches = reviewLookTimes(report);
  if (batches.length === 0 || (batches.length === 1 && batches[0]?.length === 1)) return [];
  const calls = batches.map((times) => `[${times.join(', ')}]`).join(' then ');
  return [
    `review: call look with this jobId and atMs ${calls} (the first frame and the middle of every featured cue); ${REVIEW_CHECKS}. Also look at a few caption changes next to cues. ${REVIEW_ROUNDS}`,
  ];
}
