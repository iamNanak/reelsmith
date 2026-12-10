import { canvasSize, type Visual } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { syntheticSource } from '../../test/fakes/fake-frames.js';
import { createFakePainter } from '../../test/fakes/fake-painter.js';
import { createFakeSurface } from '../../test/fakes/fake-surface.js';
import { captionBoxFor } from '../domain/caption-box.js';
import { BROLL_STYLE_DEFAULTS } from '../domain/broll-style.js';
import type { BrollTransition } from '../domain/broll-style-types.js';
import { captionLookFor } from '../domain/caption-paint.js';
import { frameLayout } from '../domain/frame-layout.js';
import { defaultTheme } from '../domain/visual-themes.js';
import type { ClipFrameRequest } from '../ports/clip-frames.port.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import type { VisualFrameRequest } from '../ports/visual-frames.port.js';
import type { BrollArt } from './broll-art.js';
import type { PlacedBroll } from './broll-place.js';
import { createPasses, type PassCue, type PassInput } from './frame-passes.js';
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

const BROLL_FADE = BROLL_STYLE_DEFAULTS.transitions.fade as BrollTransition;

/** A B-roll on screen 0–1000 ms (held from 200 to 800 ms) in `box`, opaque. */
function brollAt(layout: PlacedBroll['layout'], box: PlacedBroll['box']): PlacedBroll {
  const item = { id: layout, path: '/p.png', anchor: { startWord: 0, endWord: 0 }, layout };
  return {
    ...{ item, index: 0, transitionId: 'fade', delayedByHook: false },
    ...{ startMs: 0, endMs: 1000, entryMs: 200, exitMs: 200, entry: BROLL_FADE },
    ...{ layout, box, mode: 'cover' as const, backdrop: 'none' as const },
  };
}

function brollArt(ids: string[]): Map<string, BrollArt> {
  const image = { width: 4, height: 4, data: new Uint8Array(64).fill(255) };
  return new Map(ids.map((id) => [id, { picture: { image, hasAlpha: false } }]));
}

/** A cue on screen 0–1000 ms that paints a small square. */
function squareCue(layer: 'back' | 'front'): PassCue {
  const span = { startFrame: 0, durationFrames: 30 };
  const region = { box: { x: 0, y: 0, width: 2, height: 2 }, data: new Uint8Array(16).fill(255) };
  const schedule = {
    markers: { fps: 30, in: span, hold: span, out: span },
    ...{ startMs: 0, anchorStartMs: 0, anchorEndMs: 1000, endMs: 2000 },
    ...{ id: layer, slot: layer, visibleFromMs: 0, visibleToMs: 1000 },
  };
  return {
    key: layer,
    schedule,
    animation: { paint: () => region, dispose: () => undefined },
    layer,
  };
}

function oneCaption() {
  const unit = {
    words: [0],
    text: 'Hi',
    emphasis: false,
    startMs: 0,
    endMs: 1000,
    highlightEndMs: 1000,
  };
  const page = { lines: [[unit]], startMs: 0, endMs: 1000 };
  const metrics = { ascent: 88, capHeight: 62, descent: 18 };
  const piece = { unit, text: 'Hi', x: 0, width: 90 };
  return {
    pages: [page],
    layouts: [{ fontPx: 88, metrics, issues: [], lines: [{ width: 90, pieces: [piece] }] }],
  };
}

// The caption draws two layers: the smart-caption scrim under its text, then the text.
describe('createPasses with B-roll', () => {
  const frameBox = { x: 0, y: 0, width: 1080, height: 1920 };
  const scene = { cues: [squareCue('back'), squareCue('front')], captions: oneCaption() };

  it('order with broll: frame, layer(back cue skipped while covering), image…, masked, image…, layer(front), layer(caption)', async () => {
    const placed = [
      brollAt('cutout', frameBox),
      brollAt('overlay', { x: 600, y: 60, width: 400, height: 400 }),
    ];
    const broll = { placed, art: brollArt(['cutout', 'overlay']) };
    const { surface, draw } = passes(true, { ...scene, broll });
    draw.draw(await firstFrame(true), 15);
    expect(surface.calls).toEqual(['frame', 'image', 'masked', 'image', 'layer', 'layer', 'layer']);
    expect(draw.brollCoverRanges).toEqual([{ startMs: 0, endMs: 1000 }]);
  });

  it('full broll in hold: clear instead of frame, no masked draw, captions still drawn last', async () => {
    const broll = { placed: [brollAt('full', frameBox)], art: brollArt(['full']) };
    const { surface, draw } = passes(true, { ...scene, broll });
    const frame = await firstFrame(true);
    draw.draw(frame, 15);
    expect(surface.calls.splice(0)).toEqual(['clear', 'image', 'layer', 'layer', 'layer']);
    // In the entry the footage still shows through the fading picture.
    draw.draw(frame, 3);
    expect(surface.calls.splice(0)).toEqual(['frame', 'image', 'layer', 'layer', 'layer']);
    expect(draw.maskMisses).toBe(0);
  });

  it('no broll input → identical call list to today (snapshot of existing scene)', async () => {
    const { surface, draw } = passes(true, scene);
    draw.draw(await firstFrame(true), 15);
    expect(surface.calls).toEqual(['frame', 'layer', 'masked', 'layer', 'layer', 'layer']);
    expect(draw.brollCoverRanges).toEqual([]);
    const empty = passes(true, { ...scene, broll: { placed: [], art: new Map() } });
    draw.draw(await firstFrame(true), 15);
    empty.draw.draw(await firstFrame(true), 15);
    expect(empty.surface.read()).toEqual(surface.read());
  });

  it('back to back: during the second fade-in the first is drawn at rest under it, footage and speaker skipped', async () => {
    const first = { ...brollAt('full', frameBox), exitMs: 0, endMs: 1000 };
    const second = { ...brollAt('full', frameBox), item: { ...first.item, id: 'next' } };
    const next = { ...second, startMs: 1000, endMs: 2000 };
    const broll = { placed: [first, next], art: brollArt(['full', 'next']) };
    const { surface, draw } = passes(true, { broll });
    // 30 fps: frame 33 is 1100 ms, inside the second's 200 ms fade-in.
    draw.draw(await firstFrame(true), 33);
    expect(surface.calls).toEqual(['clear', 'image', 'image']);
  });
});
