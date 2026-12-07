import { describe, expect, it } from 'vitest';
import { canvasSize, type TimelineSegment } from '@reelsmith/schema';
import { cropAt } from './crop-path.js';
import type { FaceSample } from './face-centres.js';
import { frameSpans } from './frame-spans.js';
import { reframePath, type ReframeSpec } from './reframe-path.js';

const rate = { num: 30, den: 1 };
const landscape = { width: 640, height: 360 };
const box = (cx: number, cy = 0.35) => ({ x: cx - 0.1, y: cy - 0.15, w: 0.2, h: 0.3 });

/** Face centre at `cx(ms)`, sampled every 100 ms for `seconds`. */
function faces(seconds: number, cx: (ms: number) => number): FaceSample[] {
  return Array.from({ length: seconds * 10 }, (_, i) => ({ atMs: i * 100, box: box(cx(i * 100)) }));
}

function spec(samples: FaceSample[], segments: TimelineSegment[], over: Partial<ReframeSpec> = {}) {
  return {
    samples,
    plan: frameSpans(segments, { rate, sampleRate: 48_000 }),
    rate,
    display: landscape,
    size: canvasSize('9:16'),
    ...over,
  };
}

const whole = (ms: number): TimelineSegment[] => [
  { sourceStartMs: 0, sourceEndMs: ms, outputStartMs: 0 },
];

/** Where the face centre lands across the 1080 px crop (0 = left edge, 1 = right edge). */
function faceInCrop(path: ReturnType<typeof reframePath>, frame: number, cx: number): number {
  if (path === undefined) throw new Error('no path');
  return (cx * path.scaled.width - cropAt(path, frame).x) / 1080;
}

describe('reframePath', () => {
  it('keeps the centre crop when no face was ever seen', () => {
    const none = Array.from({ length: 30 }, (_, i) => ({ atMs: i * 100 }));
    expect(reframePath(spec(none, whole(3000)))).toBeUndefined();
  });

  it('keeps the centre crop when the canvas shows the whole frame', () => {
    const same = spec(
      faces(3, () => 0.8),
      whole(3000),
      { size: canvasSize('16:9') },
    );
    expect(reframePath(same)).toBeUndefined();
  });

  it('centres a face sitting right of centre (podcast speaker at x 0.59–0.82)', () => {
    const path = reframePath(
      spec(
        faces(3, () => 0.705),
        whole(3000),
      ),
    );
    expect(path?.scaled).toEqual({ width: 3414, height: 1920 });
    expect(path?.moves).toEqual([]);
    expect(faceInCrop(path, 45, 0.705)).toBeCloseTo(0.5, 2);
  });

  it('clamps at the frame edges instead of showing a border', () => {
    expect(
      reframePath(
        spec(
          faces(3, () => 0.98),
          whole(3000),
        ),
      )?.start,
    ).toEqual({ x: 2334, y: 0 });
    expect(
      reframePath(
        spec(
          faces(3, () => 0.02),
          whole(3000),
        ),
      )?.start,
    ).toEqual({ x: 0, y: 0 });
  });

  it('eases about half a second when the face moves within one shot', () => {
    const slide = (ms: number) => (ms < 1500 ? 0.35 : 0.35 + Math.min(0.3, (ms - 1500) / 3000));
    const path = reframePath(spec(faces(6, slide), whole(6000)));
    expect(path?.moves.length).toBeGreaterThan(0);
    expect(path?.moves.every((m) => m.frames === 15)).toBe(true);
  });

  it("jumps at the plan's cut", () => {
    const sides = (ms: number) => (ms < 2000 ? 0.3 : 0.7);
    const cut = [
      { sourceStartMs: 0, sourceEndMs: 1500, outputStartMs: 0 },
      { sourceStartMs: 2500, sourceEndMs: 4000, outputStartMs: 1500 },
    ];
    expect(reframePath(spec(faces(4, sides), cut))?.moves).toEqual([
      { startFrame: 45, frames: 0, dx: 1366, dy: 0 },
    ]);
  });

  it('jumps at a shot change inside the clip too', () => {
    const sides = (ms: number) => (ms < 2000 ? 0.3 : 0.7);
    expect(reframePath(spec(faces(4, sides), whole(4000)))?.moves).toEqual([
      { startFrame: 60, frames: 0, dx: 1366, dy: 0 },
    ]);
  });

  it('moves vertically for a tall source on a wide canvas, face high in the crop', () => {
    const tall = spec(
      faces(3, () => 0.5),
      whole(3000),
      {
        display: { width: 360, height: 640 },
        size: canvasSize('16:9'),
      },
    );
    const path = reframePath(tall);
    expect(path?.scaled).toEqual({ width: 1920, height: 3414 });
    // face centre y 0.35 → 0.35 × 3414 − 0.4 × 1080 = 762.9 → 762 (nearest even)
    expect(path?.start).toEqual({ x: 0, y: 762 });
  });

  it('is deterministic', () => {
    const wobble = (ms: number) => 0.5 + 0.2 * Math.sin(ms / 900);
    const a = reframePath(spec(faces(10, wobble), whole(10_000)));
    const b = reframePath(spec(faces(10, wobble), whole(10_000)));
    expect(a).toEqual(b);
  });
});
