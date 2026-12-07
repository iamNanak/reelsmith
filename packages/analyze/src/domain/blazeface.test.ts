import { describe, expect, it } from 'vitest';
import { bestFace, blazeFaceAnchors, iou } from './blazeface.js';

const ANCHORS = 896;

/** Detector output with the given anchors scored (logit) and boxed (cx, cy, w, h in px offsets). */
function output(hits: { index: number; logit: number; box: [number, number, number, number] }[]) {
  const regressors = new Float32Array(ANCHORS * 16);
  const scores = new Float32Array(ANCHORS).fill(-10);
  for (const { index, logit, box } of hits) {
    scores[index] = logit;
    regressors.set(box, index * 16);
  }
  return { regressors, scores };
}

describe('blazeFaceAnchors', () => {
  it('matches the short-range layout: 16x16x2 then 8x8x6, row by row', () => {
    const anchors = blazeFaceAnchors();
    expect(anchors).toHaveLength(ANCHORS);
    // Values from MediaPipe's anchors (as shipped with the Unity BlazeFace sample).
    expect(anchors[0]).toEqual({ x: 0.03125, y: 0.03125 });
    expect(anchors[1]).toEqual({ x: 0.03125, y: 0.03125 });
    expect(anchors[2]).toEqual({ x: 0.09375, y: 0.03125 });
    expect(anchors[511]).toEqual({ x: 0.96875, y: 0.96875 });
    expect(anchors[512]).toEqual({ x: 0.0625, y: 0.0625 });
    expect(anchors[895]).toEqual({ x: 0.9375, y: 0.9375 });
  });
});

describe('bestFace', () => {
  it('gives undefined when no anchor scores above 0.5', () => {
    expect(bestFace(output([{ index: 3, logit: -0.1, box: [0, 0, 20, 20] }]))).toBeUndefined();
  });

  it('decodes a box around its anchor centre, in fractions of the 128 square', () => {
    // Anchor 0 sits at (4, 4) px; +12 px moves the centre to (16, 16); 32 px wide and tall.
    const box = bestFace(output([{ index: 0, logit: 5, box: [12, 12, 32, 32] }]));
    expect(box?.x).toBeCloseTo(0, 6);
    expect(box?.y).toBeCloseTo(0, 6);
    expect(box?.w).toBeCloseTo(0.25, 6);
    expect(box?.h).toBeCloseTo(0.25, 6);
  });

  it('averages overlapping detections by score and ignores a separate weaker face', () => {
    const box = bestFace(
      output([
        { index: 0, logit: 4, box: [12, 12, 32, 32] },
        { index: 2, logit: 4, box: [4, 12, 32, 32] },
        { index: 895, logit: 1, box: [0, 0, 10, 10] },
      ]),
    );
    expect(box?.x).toBeCloseTo(0, 6);
    expect(box?.w).toBeCloseTo(0.25, 6);
  });

  it('skips boxes with no size', () => {
    expect(bestFace(output([{ index: 0, logit: 5, box: [0, 0, 0, 10] }]))).toBeUndefined();
  });
});

describe('iou', () => {
  it('is 1 for the same box, 0 for disjoint boxes and 1/7 for a half overlap', () => {
    const a = { x: 0, y: 0, w: 1, h: 1 };
    expect(iou(a, a)).toBe(1);
    expect(iou(a, { x: 2, y: 0, w: 1, h: 1 })).toBe(0);
    expect(iou(a, { x: 0.5, y: 0.5, w: 1, h: 1 })).toBeCloseTo(0.25 / 1.75, 6);
  });
});
