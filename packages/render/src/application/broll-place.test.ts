import { canvasSize, type BrollItem, type Canvas } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { overlayBoxes } from '../domain/broll-layout.js';
import type { ScheduledBroll } from '../domain/broll-schedule.js';
import { BROLL_STYLE_DEFAULTS } from '../domain/broll-style.js';
import type { BrollTransition } from '../domain/broll-style-types.js';
import { frameLayout } from '../domain/frame-layout.js';
import type { Rect } from '../domain/geometry.js';
import { brollMotionAt } from '../domain/broll-motion.js';
import { placeBroll, type PlacedBroll } from './broll-place.js';
import type { BrollSceneSetup } from './broll-scene.js';

const style = BROLL_STYLE_DEFAULTS;
const fade = style.transitions.fade as BrollTransition;

function scheduled(id: string, extra: Partial<BrollItem> = {}): ScheduledBroll {
  const item: BrollItem = {
    id,
    path: `/pics/${id}.jpg`,
    anchor: { startWord: 0, endWord: 2 },
    layout: 'full',
    ...extra,
  };
  return {
    item,
    index: 0,
    transitionId: 'fade',
    delayedByHook: false,
    startMs: 1000,
    endMs: 3000,
    entryMs: 200,
    exitMs: 200,
    entry: fade,
  };
}

function scene(items: ScheduledBroll[], speakers: [string, Rect[]][] = []): BrollSceneSetup {
  return {
    scheduled: items,
    speakers: new Map(speakers),
    aims: new Map([['s', { x: 0.4, y: 0.3 }]]),
    issues: [],
  };
}

function place(input: { items: ScheduledBroll[]; canvas: Canvas; captionBox?: Rect }) {
  const layout = frameLayout(canvasSize(input.canvas), canvasSize('9:16'));
  return placeBroll({
    scene: scene(input.items),
    layout,
    canvas: input.canvas,
    style,
    ...(input.captionBox === undefined ? {} : { captionBox: input.captionBox }),
  });
}

describe('placeBroll', () => {
  it('falls back to card when captions sit in the top half (1:1 split-top) with BROLL_SPLIT_FALLBACK', () => {
    const captionBox = { x: 100, y: 300, width: 880, height: 120 };
    const result = place({
      items: [scheduled('s', { layout: 'split-top' })],
      canvas: '1:1',
      captionBox,
    });
    expect(result.splits).toEqual([]);
    expect(result.placed[0]).toMatchObject({ layout: 'card', backdrop: 'card', mode: 'cover' });
    expect(result.placed[0]?.dimOpacity).toBe(style.card.dimOpacity);
    expect(result.issues.map((issue) => [issue.code, issue.path, issue.severity])).toEqual([
      ['BROLL_SPLIT_FALLBACK', 'broll[0]', 'warning'],
    ]);
    // Without captions in the way the same canvas splits.
    const free = place({ items: [scheduled('s', { layout: 'split-top' })], canvas: '1:1' });
    expect(free.placed[0]?.layout).toBe('split-top');
    expect(free.issues).toEqual([]);
  });

  it('a canvas that cannot split falls back to card quietly (validateBroll warns per canvas)', () => {
    const result = place({ items: [scheduled('s', { layout: 'split-top' })], canvas: '16:9' });
    expect(result.placed[0]?.layout).toBe('card');
    expect(result.splits).toEqual([]);
    expect(result.issues).toEqual([]);
  });

  it('split-bottom yields a SplitCandidate with speakerHalf "top" and the picture in the bottom half', () => {
    const result = place({ items: [scheduled('s', { layout: 'split-bottom' })], canvas: '9:16' });
    const bottom = { x: 0, y: 960, width: 1080, height: 960 };
    expect(result.splits).toEqual([
      { range: { startMs: 1000, endMs: 3000 }, aim: { x: 0.4, y: 0.3 }, speakerHalf: 'top' },
    ]);
    expect(result.placed[0]).toMatchObject({
      layout: 'split-bottom',
      box: bottom,
      clip: bottom,
      mode: 'cover',
      backdrop: 'none',
      speakerHalf: 'top',
    });
  });

  it('a split cuts in and out hard (no black half) even with a fade; its card fallback keeps the fade', () => {
    for (const layout of ['split-top', 'split-bottom'] as const) {
      const result = place({
        items: [scheduled('s', { layout, transition: 'fade' })],
        canvas: '9:16',
      });
      expect(result.placed[0]).toMatchObject({ layout, entryMs: 0, exitMs: 0 });
      expect(brollMotionAt(result.placed[0] as PlacedBroll, 1000)?.opacity).toBe(1);
      expect(brollMotionAt(result.placed[0] as PlacedBroll, 2999)?.opacity).toBe(1);
    }
    const card = place({ items: [scheduled('s', { layout: 'split-top' })], canvas: '16:9' });
    expect(card.placed[0]).toMatchObject({ layout: 'card', entryMs: 200, exitMs: 200 });
  });

  it('overlay auto avoids the speaker box', () => {
    const layout = frameLayout(canvasSize('9:16'), canvasSize('9:16'));
    const boxes = overlayBoxes({ layout, look: style.overlay });
    const speaker = { x: 500, y: 0, width: 580, height: 700 };
    const result = placeBroll({
      scene: scene([scheduled('o', { layout: 'overlay' })], [['o', [speaker]]]),
      layout,
      canvas: '9:16',
      style,
    });
    expect(result.placed[0]?.box).toEqual(boxes.lower);
    const upper = placeBroll({
      scene: scene([scheduled('o', { layout: 'overlay', position: 'upper' })], [['o', [speaker]]]),
      layout,
      canvas: '9:16',
      style,
    });
    expect(upper.placed[0]?.box).toEqual(boxes.upper);
    expect(upper.placed[0]?.backdrop).toBe('none');
  });

  it('full covers the frame on black, cutout keeps its alpha; fit is contained over the blur', () => {
    const result = place({
      items: [
        scheduled('f'),
        scheduled('c', { layout: 'cutout' }),
        scheduled('t', { layout: 'fit' }),
      ],
      canvas: '9:16',
    });
    const frame = { x: 0, y: 0, width: 1080, height: 1920 };
    expect(result.placed.map((p) => [p.layout, p.mode, p.backdrop])).toEqual([
      ['full', 'cover', 'black'],
      ['cutout', 'cover', 'none'],
      ['fit', 'contain', 'blur'],
    ]);
    expect(result.placed.every((p) => JSON.stringify(p.box) === JSON.stringify(frame))).toBe(true);
  });

  it('collage: tiles in a column above low captions, on black over the frame, framed in the card look', () => {
    const extraPaths = ['/pics/c1.jpg', '/pics/c2.jpg'];
    const result = place({
      items: [scheduled('c', { layout: 'collage', extraPaths, holdMs: 800 })],
      canvas: '9:16',
      captionBox: { x: 100, y: 1500, width: 880, height: 200 },
    });
    const [collage] = result.placed;
    expect(collage).toMatchObject({
      layout: 'collage',
      mode: 'cover',
      backdrop: 'black',
      box: { x: 0, y: 0, width: 1080, height: 1920 },
      radiusPx: style.card.radiusPx,
      border: { color: style.card.frame.color, widthPx: style.card.frame.widthPx },
    });
    expect(collage?.tiles?.sources).toEqual(['c', 'c#1', 'c#2']);
    expect(collage?.tiles?.holdMs).toBe(800);
    expect(collage?.tiles?.cells).toEqual([
      { box: { x: 22, y: 22, width: 1036, height: 470 }, appearMs: 0 },
      { box: { x: 22, y: 514, width: 1036, height: 470 }, appearMs: 400 },
      { box: { x: 22, y: 1006, width: 1036, height: 470 }, appearMs: 800 },
    ]);
    expect(collage?.run).toBeUndefined();
  });

  it('a collage with one picture (a plan error) draws it alone on black, without tiles', () => {
    const result = place({ items: [scheduled('c', { layout: 'collage' })], canvas: '9:16' });
    expect(result.placed[0]).toMatchObject({ layout: 'collage', mode: 'cover', backdrop: 'black' });
    expect(result.placed[0]?.tiles).toBeUndefined();
  });
});
