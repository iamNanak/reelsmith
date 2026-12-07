/**
 * Decoding for MediaPipe's long-range BlazeFace as exported by Tensor46/mpface: 256x256 RGB in
 * (0–255, planar), anchors and box decoding already inside the graph. Out come 896 scores
 * (probabilities) and 896 boxes as corner points (x1, y1, x2, y2) in input pixels. Faces are
 * kept from MIN_SCORE, then greedy non-max suppression, each kept face weighted over its
 * cluster as in the short-range decoder.
 */
import { iou, weightedBox, type Box } from './blazeface.js';

export const LONG_INPUT_SIDE = 256;
/**
 * Lowest score decoded. mpface's default is 0.6; `chooseFace` keeps that bar for a face on its
 * own and accepts 0.5 only inside a short-range box, where both models agree on a face.
 */
const MIN_SCORE = 0.5;
const MIN_SUPPRESSION_IOU = 0.3;

export interface LongRangeOutput {
  readonly scores: Float32Array;
  readonly boxes: Float32Array;
}

/** A face with its confidence; `box` in model-input fractions like the short-range Box. */
export interface ScoredBox {
  readonly score: number;
  readonly box: Box;
}

function candidates({ scores, boxes }: LongRangeOutput): ScoredBox[] {
  const out: ScoredBox[] = [];
  scores.forEach((score, i) => {
    if (score < MIN_SCORE) return;
    const at = (k: number) => (boxes[i * 4 + k] ?? 0) / LONG_INPUT_SIDE;
    const box = { x: at(0), y: at(1), w: at(2) - at(0), h: at(3) - at(1) };
    if (box.w > 0 && box.h > 0) out.push({ score, box });
  });
  return out.sort((a, b) => b.score - a.score);
}

/** Every face the long-range model sees, most confident first. */
export function longRangeFaces(output: LongRangeOutput): ScoredBox[] {
  let left = candidates(output);
  const faces: ScoredBox[] = [];
  while (left.length > 0) {
    const [top] = left;
    if (top === undefined) break;
    const cluster = left.filter((c) => iou(c.box, top.box) >= MIN_SUPPRESSION_IOU);
    faces.push({ score: top.score, box: weightedBox(cluster) });
    left = left.filter((c) => iou(c.box, top.box) < MIN_SUPPRESSION_IOU);
  }
  return faces;
}
