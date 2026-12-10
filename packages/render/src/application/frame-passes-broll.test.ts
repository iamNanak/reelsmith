import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { syntheticSource } from '../../test/fakes/fake-frames.js';
import { createFakePainter } from '../../test/fakes/fake-painter.js';
import { createFakeSurface } from '../../test/fakes/fake-surface.js';
import { BROLL_STYLE_DEFAULTS } from '../domain/broll-style.js';
import type { BrollTransition } from '../domain/broll-style-types.js';
import { captionLookFor } from '../domain/caption-paint.js';
import { frameLayout } from '../domain/frame-layout.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import type { BrollArt } from './broll-art.js';
import type { PlacedBroll } from './broll-place.js';
import { createPasses, type PassCue, type PassInput } from './frame-passes.js';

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
