import { canvasSize, type Canvas, type Visual } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { syntheticSource } from '../../test/fakes/fake-frames.js';
import { createFakePainter } from '../../test/fakes/fake-painter.js';
import { createFakeSurface } from '../../test/fakes/fake-surface.js';
import { captionLookFor } from '../domain/caption-paint.js';
import { frameLayout } from '../domain/frame-layout.js';
import { defaultTheme } from '../domain/visual-themes.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import { hiddenCueRanges } from './broll-render.js';
import { createPasses } from './frame-passes.js';
import { passIssues } from './pass-issues.js';
import type { ScheduledVisual } from './visual-setup.js';

// 30 fps: frame 30 starts at 1000 ms. The face-circle is on 1000–2000 ms.
const RATE = { num: 30, den: 1 };

async function frame(size: { width: number; height: number }): Promise<RgbaFrame> {
  for await (const f of syntheticSource({ frameCount: 1, mask: true, size }).frames()) return f;
  throw new Error('no frame');
}

function visual(layout: Visual['layout']): ScheduledVisual {
  const v: Visual = {
    id: layout,
    template: 't',
    anchor: { startWord: 0, endWord: 0 },
    layout,
    data: {},
    theme: 's',
  };
  const faceBox = { x: 440, y: 300, width: 200, height: 250 };
  const window = { startMs: 1000, endMs: 2000 };
  return { visual: v, theme: defaultTheme(), window, words: [], faceBox };
}

function passes(layout: Visual['layout'], canvas: Canvas = '9:16') {
  const size = canvasSize(canvas);
  const surface = createFakeSurface(size);
  const visuals = {
    frames: () => ({ items: [] }),
    images: { image: () => undefined },
    size,
    scheduled: [visual(layout)],
  };
  const draw = createPasses({
    surface,
    painter: createFakePainter(),
    rate: RATE,
    cues: [],
    captions: { pages: [], layouts: [] },
    look: captionLookFor(frameLayout(size, canvasSize('9:16'))),
    maskReady: true,
    skipSpeakerOverOwnFootage: true,
    visuals,
  });
  return { surface, draw, size };
}

describe('face-circle passes', () => {
  it('clears the footage and draws the speaker into the circle only while it is on', async () => {
    const { surface, draw, size } = passes('face-circle');
    const f = await frame(size);
    draw.draw(f, 29);
    expect(surface.calls.splice(0)).toEqual(['frame']);
    draw.draw(f, 30);
    expect(surface.calls.splice(0)).toEqual(['clear', 'image']);
    draw.draw(f, 60);
    expect(surface.calls.splice(0)).toEqual(['frame']);
    expect(hiddenCueRanges(draw)).toEqual([{ startMs: 1000, endMs: 2000 }]);
    // viz drew nothing on the one face-circle frame: reported, like an empty split.
    expect(passIssues(draw).map((i) => [i.code, i.message])).toEqual([
      [
        'FACE_CIRCLE_PANEL_EMPTY',
        '1 face-circle frames had nothing drawn behind the circle, so the board stayed black.',
      ],
    ]);
  });

  it('reports a wide canvas and draws no circle there', async () => {
    const { surface, draw, size } = passes('face-circle', '16:9');
    draw.draw(await frame(size), 30);
    expect(surface.calls).toEqual(['frame']);
    expect(passIssues(draw).map((i) => i.code)).toEqual(['FACE_CIRCLE_CANVAS_FALLBACK']);
  });

  it('changes nothing without a face-circle visual', () => {
    const { draw } = passes('full-screen');
    expect(hiddenCueRanges(draw)).toEqual([]);
    expect(passIssues(draw)).toEqual([]);
  });
});
