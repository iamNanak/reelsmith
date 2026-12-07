import { describe, expect, it } from 'vitest';
import { LONG_INPUT_SIDE, longRangeFaces } from './blazeface-long.js';

const ANCHORS = 896;
const S = LONG_INPUT_SIDE;

/** mpface output with the given anchors scored (probability) and boxed (x1, y1, x2, y2 px). */
function output(hits: { index: number; score: number; box: [number, number, number, number] }[]) {
  const scores = new Float32Array(ANCHORS);
  const boxes = new Float32Array(ANCHORS * 4);
  for (const { index, score, box } of hits) {
    scores[index] = score;
    boxes.set(box, index * 4);
  }
  return { scores, boxes };
}

describe('longRangeFaces', () => {
  it('turns corner boxes in input pixels into fractions, most confident first', () => {
    const faces = longRangeFaces(
      output([
        { index: 3, score: 0.7, box: [64, 64, 96, 96] },
        { index: 9, score: 0.9, box: [160, 32, 192, 64] },
      ]),
    );
    expect(faces.map((f) => f.score)).toEqual([0.9, 0.7].map(Math.fround));
    expect(faces[1]?.box).toEqual({ x: 64 / S, y: 64 / S, w: 32 / S, h: 32 / S });
  });

  it('drops faces under the score threshold and empty boxes', () => {
    const faces = longRangeFaces(
      output([
        { index: 1, score: 0.45, box: [0, 0, 32, 32] },
        { index: 2, score: 0.95, box: [40, 40, 40, 60] },
      ]),
    );
    expect(faces).toEqual([]);
  });

  it('merges overlapping detections of one face into a score-weighted box', () => {
    const faces = longRangeFaces(
      output([
        { index: 1, score: 0.8, box: [64, 64, 96, 96] },
        { index: 2, score: 0.8, box: [68, 64, 100, 96] },
      ]),
    );
    expect(faces).toHaveLength(1);
    expect(faces[0]?.box.x).toBeCloseTo(66 / S, 6);
  });

  it('keeps two separate heads apart', () => {
    const faces = longRangeFaces(
      output([
        { index: 1, score: 0.8, box: [64, 64, 80, 80] },
        { index: 2, score: 0.7, box: [84, 64, 100, 80] },
      ]),
    );
    expect(faces).toHaveLength(2);
  });
});
