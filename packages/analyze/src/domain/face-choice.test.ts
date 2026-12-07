import { describe, expect, it } from 'vitest';
import {
  ALONE_MIN_SCORE,
  chooseFace,
  LONG_PROBE_EVERY,
  needsLongRange,
  OVERSIZE_AREA_RATIO,
} from './face-choice.js';

// From walk-and-talk-01 at 6 s: one short-range box over two heads the long model sees apart.
const merged = { x: 0.58, y: 0.436, w: 0.154, h: 0.281 };
const headA = { score: 0.62, box: { x: 0.617, y: 0.529, w: 0.072, h: 0.132 } };
const headB = { score: 0.5, box: { x: 0.6, y: 0.45, w: 0.07, h: 0.13 } };
// A close-up: both models agree on one face of about the same size.
const closeUp = { x: 0.34, y: 0.39, w: 0.3, h: 0.22 };
const closeUpLong = { score: 0.9, box: { x: 0.35, y: 0.4, w: 0.28, h: 0.2 } };

describe('chooseFace', () => {
  it('keeps the short-range box when the long model agrees', () => {
    expect(chooseFace(closeUp, [closeUpLong])).toBe(closeUp);
  });

  it('keeps the short-range box when the long model sees nothing inside it', () => {
    expect(chooseFace(closeUp, [])).toBe(closeUp);
    const elsewhere = { score: 0.9, box: { x: 0.01, y: 0.01, w: 0.05, h: 0.05 } };
    expect(chooseFace(closeUp, [elsewhere])).toBe(closeUp);
  });

  it('takes the most confident long-range face when short range sees none', () => {
    expect(chooseFace(undefined, [headA, headB])).toBe(headA.box);
    expect(chooseFace(undefined, [])).toBeUndefined();
  });

  it('fills from the long-range face nearest the last face, not the most confident', () => {
    const left = { score: 0.9, box: { x: 0.1, y: 0.3, w: 0.1, h: 0.1 } };
    const right = { score: 0.7, box: { x: 0.7, y: 0.3, w: 0.1, h: 0.1 } };
    expect(chooseFace(undefined, [left, right], { x: 0.68, y: 0.32, w: 0.1, h: 0.1 })).toBe(
      right.box,
    );
    expect(chooseFace(undefined, [left, right])).toBe(left.box);
  });

  it('leaves a sample empty rather than fill it with a face far from the last one', () => {
    const bystander = { score: 0.9, box: { x: 0.45, y: 0.1, w: 0.1, h: 0.06 } };
    const closeUp = { x: 0.0, y: 0.2, w: 0.7, h: 0.4 };
    expect(chooseFace(undefined, [bystander], closeUp)).toBeUndefined();
  });

  it('needs the higher score for a long-range face with no short-range box around it', () => {
    expect(chooseFace(undefined, [headB])).toBeUndefined();
    expect(headB.score).toBeLessThan(ALONE_MIN_SCORE);
  });

  it('accepts a weaker long-range face inside a short-range box', () => {
    expect(chooseFace(merged, [headB])).toBe(headB.box);
  });

  it('splits a short-range box that holds two long-range faces', () => {
    expect(chooseFace(merged, [headA, headB])).toBe(headA.box);
  });

  it('stays on the same head when splitting a merged box', () => {
    expect(chooseFace(merged, [headA, headB], headB.box)).toBe(headB.box);
  });

  it('replaces an oversize short-range box with the one small face inside it', () => {
    expect(merged.w * merged.h).toBeGreaterThan(OVERSIZE_AREA_RATIO * headA.box.w * headA.box.h);
    expect(chooseFace(merged, [headA])).toBe(headA.box);
  });
});

describe('needsLongRange', () => {
  it('probes every n-th sample of a close-up clip', () => {
    const runs = Array.from({ length: LONG_PROBE_EVERY + 1 }, (_, index) =>
      needsLongRange({ index, shortFound: true, wide: false }),
    );
    expect(runs.filter(Boolean)).toHaveLength(2);
    expect(runs[0]).toBe(true);
    expect(runs[LONG_PROBE_EVERY]).toBe(true);
  });

  it('runs when short range sees nothing, and on every sample of a wide clip', () => {
    expect(needsLongRange({ index: 3, shortFound: false, wide: false })).toBe(true);
    expect(needsLongRange({ index: 3, shortFound: true, wide: true })).toBe(true);
  });
});
