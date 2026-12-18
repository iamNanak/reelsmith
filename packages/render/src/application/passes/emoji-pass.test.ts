import { describe, expect, it } from 'vitest';
import { createFakePainter } from '../../../test/fakes/fake-painter.js';
import { createFakeSurface } from '../../../test/fakes/fake-surface.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import { EmojiPass } from './emoji-pass.js';
import type { PassContext } from './layer-pass.js';

const SIZE = { width: 1080, height: 1920 };
const FRAME: RgbaFrame = { width: 4, height: 4, data: new Uint8Array(64).fill(255) };
const IMAGE = { width: 2, height: 2, data: new Uint8Array(16).fill(255) };
const FACE_CIRCLE = {
  circle: { x: 335, y: 1356, width: 410, height: 410 },
  src: { x: 240, y: 150, width: 600, height: 600 },
  boardBottom: 1106,
};

function pass() {
  const surface = createFakeSurface(SIZE);
  const emoji = new EmojiPass({
    surface,
    painter: createFakePainter(),
    frames: () => ({
      items: [{ kind: 'image', ref: 'emoji:1f525', x: 500, y: 1000, width: 100, height: 100 }],
    }),
    images: { image: (ref: string) => (ref === 'emoji:1f525' ? IMAGE : undefined) },
    size: SIZE,
    emojis: [{ pop: { word: 3, atMs: 1000, emoji: '1f525' } }],
  });
  return { surface, emoji };
}

function ctx(extra: Partial<PassContext> = {}): PassContext {
  return { index: 0, atMs: 1000, view: undefined, marks: { drawnUnderSpeaker: false }, ...extra };
}

describe('EmojiPass', () => {
  it('draws a pop while no face-circle is on screen', () => {
    const { surface, emoji } = pass();
    emoji.render(FRAME, ctx());
    expect(surface.calls).toEqual(['layer']);
  });

  it('draws no pop while a face-circle is on screen (the visual owns the frame)', () => {
    const { surface, emoji } = pass();
    emoji.render(FRAME, ctx({ faceCircle: FACE_CIRCLE }));
    expect(surface.calls).toEqual([]);
  });
});
