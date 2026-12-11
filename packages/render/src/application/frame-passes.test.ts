import { canvasSize, type Visual } from '@reelsmith/schema';
import { STAGE_BACKDROP_REF } from '@reelsmith/viz';
import { describe, expect, it } from 'vitest';
import { syntheticSource } from '../../test/fakes/fake-frames.js';
import { createFakePainter } from '../../test/fakes/fake-painter.js';
import { createFakeSurface } from '../../test/fakes/fake-surface.js';
import { captionBoxFor } from '../domain/caption-box.js';
import { captionLookFor } from '../domain/caption-paint.js';
import { frameLayout } from '../domain/frame-layout.js';
import { defaultTheme } from '../domain/visual-themes.js';
import type { ClipFrameRequest } from '../ports/clip-frames.port.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import type { VisualFrameRequest } from '../ports/visual-frames.port.js';
import { createPasses, type PassInput } from './frame-passes.js';
import type { ScheduledVisual } from './visual-setup.js';

async function firstFrame(mask: boolean): Promise<RgbaFrame> {
  for await (const frame of syntheticSource({ frameCount: 1, mask }).frames()) return frame;
  throw new Error('no frame');
}

function passes(maskReady: boolean, extra: Partial<PassInput> = {}) {
  const surface = createFakeSurface({ width: 1080, height: 1920 });
  const draw = createPasses({
    ...extra,
    surface,
    painter: createFakePainter(),
    rate: { num: 30, den: 1 },
    cues: [],
    captions: { pages: [], layouts: [] },
    look: captionLookFor(frameLayout(canvasSize('9:16'), canvasSize('9:16'))),
    maskReady,
    skipSpeakerOverOwnFootage: true,
    ...extra,
  });
  return { surface, draw };
}

describe('createPasses', () => {
  it('has no caption pass when no word is kept, nor a speaker redraw with nothing under it', async () => {
    const { surface, draw } = passes(true);
    draw.draw(await firstFrame(true), 0);
    expect(surface.calls).toEqual(['frame']);
    expect(draw.maskMisses).toBe(0);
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

function scheduled(id: string, layout: Visual['layout']): ScheduledVisual {
  const visual: Visual = {
    id,
    template: 'counter',
    anchor: { startWord: 0, endWord: 0 },
    layout,
    data: {},
    theme: 'style-default',
  };
  return { visual, theme: defaultTheme(), window: { startMs: 0, endMs: 1000 }, words: [] };
}

describe('createPasses with a camera and visuals', () => {
  it('moves only the footage and the speaker with the camera', async () => {
    const view = { x: 100, y: 200, width: 540, height: 960 };
    const { surface, draw } = passes(true, { camera: { viewAt: () => view } });
    draw.draw(await firstFrame(true), 0);
    expect(surface.calls).toEqual(['frame+camera', 'masked+camera']);
  });

  it("hands the camera each frame's reframe crop", async () => {
    const seen: unknown[] = [];
    const camera = { viewAt: (_ms: number, crop?: unknown) => (seen.push(crop), undefined) };
    const { draw } = passes(true, { camera });
    const crop = { x: 1756, y: 0, width: 3414, height: 1920 };
    draw.draw({ ...(await firstFrame(true)), crop }, 0);
    draw.draw(await firstFrame(true), 1);
    expect(seen).toEqual([crop, undefined]);
  });

  it('draws behind-speaker visuals under the speaker and the rest on top', async () => {
    const asked: VisualFrameRequest[] = [];
    const frames = (request: VisualFrameRequest) => {
      asked.push(request);
      return {
        items: [
          { kind: 'rect' as const, x: 10, y: 10, width: 20, height: 20, fill: 'accent' as const },
        ],
      };
    };
    const visuals = {
      frames,
      images: { image: () => undefined },
      size: canvasSize('9:16'),
      scheduled: [scheduled('behind', 'behind-speaker'), scheduled('plate', 'lower-plate')],
    };
    const { surface, draw } = passes(true, { visuals });
    draw.draw(await firstFrame(true), 3);
    expect(surface.calls).toEqual(['frame', 'layer', 'masked', 'layer']);
    expect(asked.map((request) => [request.visual.id, request.atMs])).toEqual([
      ['behind', 100],
      ['plate', 100],
    ]);
  });

  it('skips the speaker redraw when only visuals over the speaker are drawn', async () => {
    const rect = {
      kind: 'rect' as const,
      x: 0,
      y: 0,
      width: 9,
      height: 9,
      fill: 'accent' as const,
    };
    const visuals = {
      frames: () => ({ items: [rect] }),
      images: { image: () => undefined },
      size: canvasSize('9:16'),
      scheduled: [scheduled('plate', 'lower-plate')],
    };
    const { surface, draw } = passes(true, { visuals });
    draw.draw(await firstFrame(true), 0);
    expect(surface.calls).toEqual(['frame', 'layer']);
  });

  it('tells viz where the captions sit, and nothing when there are none', async () => {
    const asked: VisualFrameRequest[] = [];
    const visuals = {
      frames: (request: VisualFrameRequest) => (asked.push(request), { items: [] }),
      images: { image: () => undefined },
      size: canvasSize('9:16'),
      scheduled: [scheduled('plate', 'lower-plate')],
    };
    const unit = {
      words: [0],
      text: 'Hi',
      emphasis: false,
      startMs: 0,
      endMs: 1,
      highlightEndMs: 1,
    };
    const page = { lines: [[unit]], startMs: 0, endMs: 1000 };
    const metrics = { ascent: 88, capHeight: 62, descent: 18 };
    const layout = { fontPx: 88, metrics, issues: [], lines: [{ width: 90, pieces: [] }] };
    const captions = { pages: [page], layouts: [layout] };
    passes(true, { visuals, captions }).draw.draw(await firstFrame(true), 0);
    passes(true, { visuals }).draw.draw(await firstFrame(true), 0);
    const look = captionLookFor(frameLayout(canvasSize('9:16'), canvasSize('9:16')));
    expect(asked[0]?.captionBox).toEqual(captionBoxFor([layout], look));
    expect(asked[1]?.captionBox).toBeUndefined();
  });

  it('draws a behind-speaker visual viz marks inFront over the speaker, and reports it', async () => {
    const asked: VisualFrameRequest[] = [];
    const rect = {
      kind: 'rect' as const,
      x: 0,
      y: 0,
      width: 9,
      height: 9,
      fill: 'accent' as const,
    };
    const speakerBoxes = [{ x: 1, y: 2, width: 3, height: 4 }];
    const visuals = {
      frames: (request: VisualFrameRequest) => (
        asked.push(request),
        { items: [rect], inFront: true }
      ),
      images: { image: () => undefined },
      size: canvasSize('9:16'),
      scheduled: [{ ...scheduled('behind', 'behind-speaker'), speakerBoxes }],
    };
    const { surface, draw } = passes(true, { visuals });
    draw.draw(await firstFrame(true), 0);
    // Moved in front, it is not under the speaker, so the speaker redraw is skipped.
    expect(surface.calls).toEqual(['frame', 'layer']);
    expect(draw.visualsInFront).toEqual(['behind']);
    expect(asked[0]?.speakerBoxes).toEqual(speakerBoxes);
  });

  it('reports display-list images it could not find', async () => {
    const visuals = {
      frames: () => ({
        items: [{ kind: 'image' as const, ref: 'flag:in', x: 0, y: 0, width: 9, height: 9 }],
      }),
      images: { image: () => undefined },
      size: canvasSize('9:16'),
      scheduled: [scheduled('v', 'full-screen')],
    };
    const { draw } = passes(false, { visuals });
    draw.draw(await firstFrame(true), 0);
    expect(draw.missingImages).toEqual(['flag:in']);
  });

  it('resolves the stage backdrop to a blurred copy of the footage, made once per visual', async () => {
    const stage = {
      kind: 'image' as const,
      ref: STAGE_BACKDROP_REF,
      x: 0,
      y: 0,
      width: 1080,
      height: 1920,
    };
    const seen: unknown[] = [];
    const painter = createFakePainter();
    const watching = {
      ...painter,
      paintDisplayList: (paint: Parameters<typeof painter.paintDisplayList>[0]) => {
        seen.push(paint.images.image(STAGE_BACKDROP_REF));
        return painter.paintDisplayList(paint);
      },
    };
    const visuals = {
      frames: (req: VisualFrameRequest) => ({
        items: [{ ...stage, opacity: req.atMs < 50 ? 0.5 : 1 }],
      }),
      images: { image: () => undefined },
      size: canvasSize('9:16'),
      scheduled: [scheduled('v', 'full-screen')],
    };
    const { draw } = passes(false, { visuals, painter: watching });
    const frame = await firstFrame(true);
    for (const index of [0, 3]) draw.draw(frame, index);
    expect(seen).toHaveLength(2);
    expect(seen[0]).toMatchObject({ width: 36, height: 64 });
    expect(seen[1]).toBe(seen[0]);
    expect(draw.missingImages).toEqual([]);
  });

  it('loads each frame of a video clip before drawing it, and draws that frame', async () => {
    const loaded: { refs: string[]; ms: number[] }[] = [];
    const asked: number[] = [];
    const clips = {
      load: (requests: readonly ClipFrameRequest[]) => {
        loaded.push({ refs: requests.map((r) => r.ref), ms: requests.map((r) => r.frameMs) });
        return Promise.resolve();
      },
      frame: (request: ClipFrameRequest) => {
        asked.push(request.frameMs);
        return { width: 2, height: 2, data: new Uint8Array(16) };
      },
      close: () => Promise.resolve(),
    };
    const clip = { kind: 'image' as const, ref: '/c.mp4', x: 0, y: 0, width: 1080, height: 958.4 };
    const visuals = {
      frames: (req: VisualFrameRequest) => ({ items: [{ ...clip, frameMs: 500 + req.atMs }] }),
      images: { image: () => undefined },
      clips,
      size: canvasSize('9:16'),
      scheduled: [scheduled('v', 'full-screen')],
    };
    const { draw } = passes(false, { visuals });
    const frame = await firstFrame(true);
    for (const index of [0, 3]) {
      await draw.beforeDraw?.(index);
      draw.draw(frame, index);
    }
    expect(loaded).toEqual([
      { refs: ['/c.mp4'], ms: [500] },
      { refs: ['/c.mp4'], ms: [600] },
    ]);
    expect(asked).toEqual([500, 600]);
    expect(draw.missingImages).toEqual([]);
  });

  it('reports a clip as missing when there is nothing to decode it', async () => {
    const clip = { kind: 'image' as const, ref: '/c.mp4', x: 0, y: 0, width: 9, height: 9 };
    const visuals = {
      frames: () => ({ items: [{ ...clip, frameMs: 0 }] }),
      images: { image: () => undefined },
      size: canvasSize('9:16'),
      scheduled: [scheduled('v', 'full-screen')],
    };
    const { draw } = passes(false, { visuals });
    await draw.beforeDraw?.(0);
    draw.draw(await firstFrame(true), 0);
    expect(draw.missingImages).toEqual(['/c.mp4']);
  });
});
