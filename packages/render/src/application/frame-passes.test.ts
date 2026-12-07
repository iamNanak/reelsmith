import { describe, expect, it } from 'vitest';
import { syntheticSource } from '../../test/fakes/fake-frames.js';
import { createFakePainter } from '../../test/fakes/fake-painter.js';
import { createFakeSurface } from '../../test/fakes/fake-surface.js';
import { DEFAULT_CAPTION_LOOK } from '../domain/caption-paint.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import { createPasses } from './frame-passes.js';

async function firstFrame(mask: boolean): Promise<RgbaFrame> {
  for await (const frame of syntheticSource({ frameCount: 1, mask }).frames()) return frame;
  throw new Error('no frame');
}

function passes(maskReady: boolean) {
  const surface = createFakeSurface({ width: 1080, height: 1920 });
  const draw = createPasses({
    surface,
    painter: createFakePainter(),
    rate: { num: 30, den: 1 },
    cues: [],
    captions: { pages: [], layouts: [] },
    look: DEFAULT_CAPTION_LOOK,
    maskReady,
  });
  return { surface, draw };
}

describe('createPasses', () => {
  it('has no caption pass when no word is kept', async () => {
    const { surface, draw } = passes(true);
    draw.draw(await firstFrame(true), 0);
    expect(surface.calls).toEqual(['frame', 'masked']);
  });

  it('skips the masked pass when the mask is not ready', async () => {
    const { surface, draw } = passes(false);
    draw.draw(await firstFrame(true), 0);
    expect(surface.calls).toEqual(['frame']);
    expect(draw.maskMisses).toBe(0);
  });

  it('counts frames that should have had a mask but are fully opaque', async () => {
    const { surface, draw } = passes(true);
    draw.draw(await firstFrame(false), 0);
    expect(surface.calls).toEqual(['frame']);
    expect(draw.maskMisses).toBe(1);
  });
});
