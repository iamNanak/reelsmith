import { describe, expect, it } from 'vitest';
import { frameEdges, shotCrop, type FrameEdges } from './footage-frame.js';

const size = { width: 50, height: 100 };

/** A grey frame, with rows or cells painted by `paint(x, y)` when it returns a value. */
function frameOf(paint: (x: number, y: number) => number | undefined = () => undefined) {
  const out = new Uint8Array(size.width * size.height);
  for (let y = 0; y < size.height; y += 1)
    for (let x = 0; x < size.width; x += 1) out[y * size.width + x] = paint(x, y) ?? 110;
  return out;
}

const stripes = (x: number): number => (x % 2 === 0 ? 240 : 20);

describe('frameEdges', () => {
  it('finds letterbox bars at the top and bottom', () => {
    const edges = frameEdges(
      frameOf((_, y) => (y < 10 || y >= 88 ? 2 : undefined)),
      size,
    );
    expect(edges.barTop).toBeCloseTo(0.1, 5);
    expect(edges.barBottom).toBeCloseTo(0.12, 5);
  });

  it('sees text burned in along the bottom of the picture, not in a plain frame', () => {
    const subtitled = frameOf((x, y) => (y >= 82 && y < 92 ? stripes(x) : undefined));
    expect(frameEdges(subtitled, size).bottomText).toBe(true);
    expect(frameEdges(frameOf(), size).bottomText).toBe(false);
  });
});

const plain: FrameEdges = {
  barTop: 0,
  barBottom: 0,
  bottomText: false,
  corners: [0, 1, 2, 3].map(() => ({ mean: 110, edges: 0 })),
};

describe('shotCrop', () => {
  it('cuts only the bars every checked frame shows', () => {
    const frames = [
      { ...plain, barTop: 0.1, barBottom: 0.1 },
      { ...plain, barTop: 0.12, barBottom: 0.1 },
      { ...plain, barTop: 0.1, barBottom: 0 },
    ];
    expect(shotCrop(frames, true)).toEqual({ top: 0.1, bottom: 0 });
  });

  it('cuts the bottom band when two of three frames carry text there', () => {
    const text = { ...plain, bottomText: true };
    expect(shotCrop([text, text, plain], true).bottom).toBeCloseTo(0.24, 3);
    expect(shotCrop([text, plain, plain], true).bottom).toBe(0);
  });

  it('cuts a corner that holds a sharp, unchanging patch while the shot moves', () => {
    const logo = { mean: 140, edges: 0.3 };
    const marked = {
      ...plain,
      corners: [plain.corners[0], logo, plain.corners[2], plain.corners[3]],
    } as FrameEdges;
    expect(shotCrop([marked, marked, marked], true).top).toBeCloseTo(0.16, 3);
    expect(shotCrop([marked, marked, marked], false).top).toBe(0);
  });
});
