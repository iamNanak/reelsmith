import * as napi from '@napi-rs/canvas';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RgbaFrame } from '../ports/frame.port.js';
import { createBandPath } from './napi-band-path.js';
import { createLayerCache, type Step } from './napi-full-path.js';

vi.mock('@napi-rs/canvas', async (original) => {
  const real = await original<typeof napi>();
  return { ...real, createCanvas: vi.fn(real.createCanvas) };
});

const WIDTH = 64;
const HEIGHT = 96;

function frame(): RgbaFrame {
  const data = new Uint8Array(WIDTH * HEIGHT * 4);
  for (let i = 0; i < data.length; i += 1) data[i] = (i * 31) % 256;
  return { width: WIDTH, height: HEIGHT, data };
}

/** Footage, one opaque layer over rows top..bottom and the frame's own speaker. */
function steps(footage: RgbaFrame, top: number, bottom: number): Step[] {
  const box = { x: 0, y: top, width: 8, height: bottom - top };
  const region = { box, data: new Uint8Array(box.width * box.height * 4).fill(255) };
  return [
    { kind: 'frame', frame: footage, view: undefined },
    { kind: 'layer', region },
    { kind: 'masked', frame: footage, view: undefined },
  ];
}

describe('band path canvases', () => {
  beforeEach(() => {
    vi.mocked(napi.createCanvas).mockClear();
  });

  it('keeps a canvas pair per band height while caption pages switch between heights', () => {
    const path = createBandPath(WIDTH, createLayerCache());
    const footage = frame();
    const heights = [
      [10, 40],
      [50, 70],
      [10, 40],
      [5, 35],
      [50, 70],
      [60, 90],
    ] as const;
    for (let round = 0; round < 10; round += 1) {
      for (const [top, bottom] of heights) {
        path.band({ steps: steps(footage, top, bottom), top, bottom });
      }
    }
    // Two heights (30 and 20 rows) in turn: one canvas pair each, made once, not per switch.
    const made = vi.mocked(napi.createCanvas).mock.calls.filter(([width]) => width === WIDTH);
    expect(made).toHaveLength(4);
  });
});
