import { canvasSize, type Canvas, type Visual } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { syntheticSource } from '../../test/fakes/fake-frames.js';
import { createFakePainter } from '../../test/fakes/fake-painter.js';
import { createFakeSurface } from '../../test/fakes/fake-surface.js';
import { captionLookFor } from '../domain/caption-paint.js';
import { frameLayout } from '../domain/frame-layout.js';
import { medianAim, splitBand } from '../domain/split-band.js';
import { defaultTheme } from '../domain/visual-themes.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import { createPasses, type PassInput } from './frame-passes.js';
import { splitWindows } from './split-setup.js';
import type { ScheduledVisual } from './visual-setup.js';

// 30 fps: frame 30 starts at 1000 ms. The split is on 1000–2000 ms.
const RATE = { num: 30, den: 1 };
const SOURCE = { width: 1080, height: 1920 };
const splits = {
  candidates: [{ range: { startMs: 1000, endMs: 2000 }, aim: { x: 0.5, y: 0.5 } }],
  source: SOURCE,
};

async function frame(width = 1080, height = 1920): Promise<RgbaFrame> {
  for await (const f of syntheticSource({
    frameCount: 1,
    mask: true,
    size: { width, height },
  }).frames())
    return f;
  throw new Error('no frame');
}

function visual(id: string, layout: Visual['layout']): ScheduledVisual {
  const v: Visual = {
    id,
    template: 't',
    anchor: { startWord: 0, endWord: 0 },
    layout,
    data: {},
    theme: 's',
  };
  return { visual: v, theme: defaultTheme(), window: { startMs: 1000, endMs: 2000 }, words: [] };
}

const rect = { kind: 'rect' as const, x: 0, y: 0, width: 9, height: 9, fill: 'accent' as const };

function passes(extra: Partial<PassInput> = {}, canvas: Canvas = '9:16') {
  const size = canvasSize(canvas);
  const surface = createFakeSurface(size);
  const draw = createPasses({
    surface,
    painter: createFakePainter(),
    rate: RATE,
    cues: [],
    captions: { pages: [], layouts: [] },
    look: captionLookFor(frameLayout(size, canvasSize('9:16'))),
    maskReady: true,
    skipSpeakerOverOwnFootage: true,
    splits,
    ...extra,
  });
  return { surface, draw };
}

describe('split-screen passes', () => {
  it('clears and draws only the speaker band while the split is on, with hard cuts', async () => {
    const { surface, draw } = passes();
    const f = await frame();
    draw.draw(f, 29);
    expect(surface.calls.splice(0)).toEqual(['frame']);
    draw.draw(f, 30);
    expect(surface.calls.splice(0)).toEqual(['clear', 'band']);
    draw.draw(f, 59);
    expect(surface.calls.splice(0)).toEqual(['clear', 'band']);
    draw.draw(f, 60);
    expect(surface.calls.splice(0)).toEqual(['frame']);
    expect(draw.splitRanges).toEqual([{ startMs: 1000, endMs: 2000 }]);
  });

  it('holds the camera still during the split', async () => {
    const view = { x: 100, y: 200, width: 540, height: 960 };
    const { surface, draw } = passes({ camera: { viewAt: () => view } });
    draw.draw(await frame(), 45);
    expect(surface.calls).toEqual(['clear', 'band']);
  });

  it('skips behind-speaker visuals and counts split frames with an empty top half', async () => {
    const asked: string[] = [];
    const visuals = {
      frames: (request: { visual: Visual }) => {
        asked.push(request.visual.id);
        return request.visual.id === 'split' ? { items: [] } : { items: [rect] };
      },
      images: { image: () => undefined },
      size: canvasSize('9:16'),
      scheduled: [visual('behind', 'behind-speaker'), visual('split', 'split')],
    };
    const { surface, draw } = passes({ visuals });
    draw.draw(await frame(), 40);
    expect(surface.calls).toEqual(['clear', 'band']);
    expect(asked).toEqual(['split']);
    expect(draw.emptySplitFrames).toBe(1);
  });

  it('does not count a B-roll split as an empty top half', async () => {
    const visuals = {
      frames: () => ({ items: [] }),
      images: { image: () => undefined },
      size: canvasSize('9:16'),
      scheduled: [visual('plate', 'lower-plate')],
    };
    const { draw } = passes({ visuals, broll: { placed: [], art: new Map() } });
    draw.draw(await frame(), 40);
    expect(draw.emptySplitFrames).toBe(1);
    const half = { x: 0, y: 0, width: 1080, height: 960 };
    const item = {
      id: 'b',
      path: '/b.png',
      anchor: { startWord: 0, endWord: 0 },
      layout: 'split-top' as const,
    };
    const fade = {
      label: 'None',
      durationMs: 0,
      minMs: 0,
      easing: [0, 0, 1, 1] as const,
      sound: 'none',
      leadMs: 0,
      gainDb: -8,
    };
    const still = { opacity: 1, xPct: 0, yPct: 0, scale: 1 };
    const placed = {
      ...{ item, index: 0, transitionId: 'none', delayedByHook: false },
      ...{
        startMs: 1000,
        endMs: 2000,
        entryMs: 0,
        exitMs: 0,
        entry: { ...fade, from: still, to: still },
      },
      ...{
        layout: item.layout,
        box: half,
        clip: half,
        mode: 'cover' as const,
        backdrop: 'none' as const,
      },
    };
    const image = { width: 2, height: 2, data: new Uint8Array(16).fill(255) };
    const art = new Map([['b', { picture: { image, hasAlpha: false } }]]);
    const withBroll = passes({ visuals, broll: { placed: [placed], art } });
    withBroll.draw.draw(await frame(), 40);
    expect(withBroll.surface.calls).toEqual(['clear', 'band', 'image']);
    expect(withBroll.draw.emptySplitFrames).toBe(0);
  });

  it('draws the split visual over the band', async () => {
    const visuals = {
      frames: () => ({ items: [rect] }),
      images: { image: () => undefined },
      size: canvasSize('9:16'),
      scheduled: [visual('split', 'split')],
    };
    const { surface, draw } = passes({ visuals });
    draw.draw(await frame(), 40);
    expect(surface.calls).toEqual(['clear', 'band', 'layer']);
    expect(draw.emptySplitFrames).toBe(0);
  });

  it('does not split on a canvas that cannot', async () => {
    const { surface, draw } = passes({}, '16:9');
    draw.draw(await frame(1920, 1080), 40);
    expect(surface.calls).toEqual(['frame']);
    expect(draw.splitRanges).toEqual([]);
  });
});

describe('split band', () => {
  const win = { range: { startMs: 0, endMs: 1 }, row: 960, aim: { x: 0.5, y: 0.3 } };

  it('puts the face 25% down the speaker half, as whole rows', () => {
    const band = splitBand(win, { frame: SOURCE, source: SOURCE });
    expect(band).toEqual({ srcY: Math.round(0.3 * 1920 - 0.25 * 960), destY: 960, height: 960 });
  });

  it('stays inside the frame for a face near the top or bottom', () => {
    expect(
      splitBand({ ...win, aim: { x: 0.5, y: 0.02 } }, { frame: SOURCE, source: SOURCE }).srcY,
    ).toBe(0);
    expect(
      splitBand({ ...win, aim: { x: 0.5, y: 0.99 } }, { frame: SOURCE, source: SOURCE }).srcY,
    ).toBe(960);
  });

  it('follows the reframe crop of the frame', () => {
    const crop = { x: 0, y: 200, width: 1080, height: 2400 };
    expect(splitBand(win, { frame: SOURCE, source: SOURCE, crop }).srcY).toBe(
      Math.round(0.3 * 2400 - 200 - 240),
    );
  });

  it('aims at the median face over the words, else the centre', () => {
    const path = [0, 100, 200, 300, 400].map((atMs, i) => ({
      atMs,
      x: 0.5,
      y: [0.2, 0.3, 0.9, 0.3, 0.25][i] ?? 0,
    }));
    expect(medianAim(path, { startMs: 0, endMs: 400 }).y).toBe(0.3);
    expect(medianAim(path, { startMs: 1000, endMs: 2000 })).toEqual({ x: 0.5, y: 0.5 });
  });

  it('does not split when the captions sit in the top half', () => {
    const top = { x: 0, y: 300, width: 900, height: 200 };
    expect(splitWindows(splits.candidates, SOURCE, top)).toEqual([]);
    expect(splitWindows(splits.candidates, SOURCE, { ...top, y: 1300 })[0]?.row).toBe(960);
  });
});
