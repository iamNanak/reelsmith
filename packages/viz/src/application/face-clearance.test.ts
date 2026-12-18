import { canvasSize, type Canvas, type VizSpec } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { SETTLE_AT_MS, visualOf, WINDOW, WORDS } from '../../test/support/frames.js';
import { itemBox } from '../domain/item-box.js';
import { boxesOverlap, minTextPx, type Box } from '../domain/safe-area.js';
import { visualFrame } from './visual-frame.js';

/**
 * A data visual never covers the speaker's face. The speaker boxes are the ones render sends
 * for a talking head filling the middle band (render speaker-boxes.ts): a head box round the
 * face and a body box below it to the bottom of the frame.
 */
type Fractions = readonly [x0: number, y0: number, x1: number, y1: number];

function speakerFrom(canvas: Canvas, face: Fractions) {
  const size = canvasSize(canvas);
  const [x0, y0, x1, y1] = face;
  const w = (x1 - x0) * size.width;
  const h = (y1 - y0) * size.height;
  const head = {
    x: Math.round(x0 * size.width - 0.4 * w),
    y: Math.round(y0 * size.height - 0.4 * h),
    width: Math.round(w * 1.8),
    height: Math.round(h * 1.65),
  };
  const bodyY = Math.round(y1 * size.height + 0.2 * h);
  const body = {
    x: Math.max(0, Math.round(x0 * size.width - w)),
    y: bodyY,
    width: Math.min(size.width, Math.round(w * 3)),
    height: size.height - bodyY,
  };
  return { size, faceBox: head, speakerBoxes: [head, body] };
}

function captionsOn(canvas: Canvas): Box {
  const size = canvasSize(canvas);
  const x = Math.round(size.width * 0.09);
  const y = Math.round(size.height * 0.635);
  return { x, y, width: size.width - 2 * x, height: Math.round(size.height * 0.79) - y };
}

const STAT = { value: 15, label: 'image references per shot' };
/** The real render: a 1080×1920 talking head, the face about 35–50% down the frame. */
const CENTRAL: Fractions = [0.36, 0.35, 0.64, 0.5];
/** A lower face, with room above the head. */
const LOW: Fractions = [0.38, 0.5, 0.62, 0.6];
/** Lower still: clear of a 9:16 top card, which starts at the 15% app-bar line. */
const LOWER: Fractions = [0.38, 0.56, 0.62, 0.66];

function settled(visual: VizSpec, canvas: Canvas, face: Fractions) {
  const speaker = speakerFrom(canvas, face);
  return {
    speaker,
    list: visualFrame({
      visual,
      theme: { id: 't' },
      window: WINDOW,
      words: WORDS,
      atMs: SETTLE_AT_MS + 100,
      captionBox: captionsOn(canvas),
      ...speaker,
    }),
  };
}

function coversFace(items: ReturnType<typeof visualFrame>['items'], face: Box): boolean {
  return items.some((item) => {
    const box = itemBox(item);
    return box !== undefined && boxesOverlap(box, face);
  });
}

const LAYOUTS = ['lower-plate', 'behind-speaker'] as const;

describe.each(LAYOUTS)('a %s stat-counter over a central face', (layout) => {
  const visual = visualOf('stat-counter', STAT, layout);

  it('never covers the face: with no face-clear room it asks for a fallback', () => {
    const { speaker, list } = settled(visual, '9:16', CENTRAL);
    expect(coversFace(list.items, speaker.faceBox)).toBe(false);
    expect(list.noRoom).toBe(true);
    expect(list.items).toEqual([]);
  });

  it('moves above the head when that room keeps it readable', () => {
    const { speaker, list } = settled(visual, '9:16', LOW);
    expect(list.noRoom).toBeUndefined();
    expect(list.items.length).toBeGreaterThan(0);
    expect(coversFace(list.items, speaker.faceBox)).toBe(false);
    for (const item of list.items) {
      if (item.kind === 'text')
        expect(item.font.sizePx).toBeGreaterThanOrEqual(minTextPx(speaker.size));
      const box = itemBox(item);
      if (box !== undefined) expect(box.y + box.height).toBeLessThanOrEqual(speaker.faceBox.y);
    }
  });
});

describe('a lower-plate the face is clear of', () => {
  it('keeps its usual place', () => {
    const visual = visualOf('stat-counter', STAT, 'lower-plate');
    const high: Fractions = [0.42, 0.08, 0.58, 0.15];
    const { list } = settled(visual, '9:16', high);
    const plain = visualFrame({
      visual,
      theme: { id: 't' },
      size: canvasSize('9:16'),
      window: WINDOW,
      words: WORDS,
      atMs: SETTLE_AT_MS + 100,
      captionBox: captionsOn('9:16'),
    });
    expect(list).toEqual(plain);
  });
});

describe('a top-card stat-counter', () => {
  const visual = visualOf('stat-counter', STAT, 'top-card');

  it('has no room when the face is where the card sits', () => {
    const high: Fractions = [0.38, 0.1, 0.62, 0.26];
    const { speaker, list } = settled(visual, '9:16', high);
    expect(list.noRoom).toBe(true);
    expect(list.items).toEqual([]);
    expect(speaker.faceBox.y).toBeLessThan(500);
  });

  it('keeps its place when the face is clear of the card', () => {
    const { list } = settled(visual, '9:16', LOWER);
    expect(list.noRoom).toBeUndefined();
    expect(list.items.length).toBeGreaterThan(0);
  });
});
