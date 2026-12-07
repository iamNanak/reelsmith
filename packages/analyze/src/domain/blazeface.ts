/**
 * Decoding for MediaPipe's BlazeFace short-range detector (128x128 input, 896 anchors), as in
 * MediaPipe's face_detection_short_range graph: SSD anchors, box regressors in input pixels,
 * sigmoid scores above 0.5, then weighted non-max suppression around the best face.
 */

export const FACE_INPUT_SIDE = 128;
/** Floats per anchor in the regressors output: box (4) and six key points (12). */
const REGRESSOR_STRIDE = 16;
const MIN_SCORE = 0.5;
const MIN_SUPPRESSION_IOU = 0.3;
const SCORE_CLIP = 100;

export interface Anchor {
  readonly x: number;
  readonly y: number;
}

/** A box in model-input fractions (0–1 of the 128x128 square): left, top, width, height. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Feature maps of the short-range model: 16x16 with 2 anchors, then 8x8 with 6. */
const FEATURE_MAPS: readonly { readonly side: number; readonly perCell: number }[] = [
  { side: 16, perCell: 2 },
  { side: 8, perCell: 6 },
];

/** Anchor centres in the order the model emits them (row, column, anchor). Sizes are all 1. */
export function blazeFaceAnchors(): Anchor[] {
  const anchors: Anchor[] = [];
  for (const { side, perCell } of FEATURE_MAPS) {
    for (let cell = 0; cell < side * side; cell += 1) {
      const centre = { x: ((cell % side) + 0.5) / side, y: (Math.floor(cell / side) + 0.5) / side };
      for (let k = 0; k < perCell; k += 1) anchors.push(centre);
    }
  }
  return anchors;
}

const ANCHORS = blazeFaceAnchors();

export interface Candidate {
  readonly score: number;
  readonly box: Box;
}

export interface DetectorOutput {
  /** [896 × 16] box and key-point regressors. */
  readonly regressors: Float32Array;
  /** [896] raw score logits. */
  readonly scores: Float32Array;
}

/** The most confident face (weighted over its overlapping detections), or undefined. */
export function bestFace({ regressors, scores }: DetectorOutput): Box | undefined {
  const candidates = decodeCandidates(regressors, scores);
  let best: Candidate | undefined;
  for (const candidate of candidates) {
    if (best === undefined || candidate.score > best.score) best = candidate;
  }
  if (best === undefined) return undefined;
  const anchor = best.box;
  const cluster = candidates.filter((c) => iou(c.box, anchor) >= MIN_SUPPRESSION_IOU);
  return weightedBox(cluster);
}

function decodeCandidates(regressors: Float32Array, scores: Float32Array): Candidate[] {
  const out: Candidate[] = [];
  ANCHORS.forEach((anchor, i) => {
    const logit = Math.min(SCORE_CLIP, Math.max(-SCORE_CLIP, scores[i] ?? -SCORE_CLIP));
    const score = 1 / (1 + Math.exp(-logit));
    if (score < MIN_SCORE) return;
    const at = (k: number) => (regressors[i * REGRESSOR_STRIDE + k] ?? 0) / FACE_INPUT_SIDE;
    const w = at(2);
    const h = at(3);
    const box = { x: anchor.x + at(0) - w / 2, y: anchor.y + at(1) - h / 2, w, h };
    if (w > 0 && h > 0) out.push({ score, box });
  });
  return out;
}

/** Intersection over union of two boxes. */
export function iou(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  return inter / (a.w * a.h + b.w * b.h - inter);
}

/** The score-weighted mean of a cluster of overlapping detections. */
export function weightedBox(cluster: readonly Candidate[]): Box {
  let total = 0;
  const sum = { x: 0, y: 0, w: 0, h: 0 };
  for (const { score, box } of cluster) {
    total += score;
    sum.x += box.x * score;
    sum.y += box.y * score;
    sum.w += box.w * score;
    sum.h += box.h * score;
  }
  return { x: sum.x / total, y: sum.y / total, w: sum.w / total, h: sum.h / total };
}
