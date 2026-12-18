import { describe, expect, it } from 'vitest';
import { createFakeSurface } from '../../../test/fakes/fake-surface.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import type { ImageDraw } from '../../ports/surface.port.js';
import { FaceCirclePass } from './face-circle-pass.js';
import type { PassContext } from './layer-pass.js';

const SIZE = { width: 1080, height: 1920 };
const FRAME: RgbaFrame = { width: 4, height: 4, data: new Uint8Array(64).fill(255) };

function spy() {
  const surface = createFakeSurface(SIZE);
  const draws: ImageDraw[] = [];
  return { draws, surface: { ...surface, drawImage: (d: ImageDraw) => draws.push(d) } };
}

function ctx(extra: Partial<PassContext> = {}): PassContext {
  return { index: 0, atMs: 0, view: undefined, marks: { drawnUnderSpeaker: false }, ...extra };
}

describe('FaceCirclePass', () => {
  it('draws the frame once into the circle, white-ringed', () => {
    const { draws, surface } = spy();
    const circle = { x: 335, y: 1356, width: 410, height: 410 };
    const src = { x: 240, y: 150, width: 600, height: 600 };
    new FaceCirclePass(surface).render(
      FRAME,
      ctx({ faceCircle: { circle, src, boardBottom: 1106 } }),
    );
    expect(draws).toEqual([
      {
        image: FRAME,
        src,
        dest: circle,
        opacity: 1,
        radiusPx: 205,
        border: { color: '#ffffff', widthPx: 13 },
        reuseKey: 'face-circle',
      },
    ]);
    expect(draws[0]?.image).toBe(FRAME);
  });

  it('draws nothing without a face-circle on screen', () => {
    const { draws, surface } = spy();
    new FaceCirclePass(surface).render(FRAME, ctx());
    expect(draws).toEqual([]);
  });
});
