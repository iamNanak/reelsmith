import { describe, expect, it } from 'vitest';
import { canvasSize } from '@reelsmith/schema';
import { validateVisual } from '../../application/validate-visual.js';
import type { DisplayList } from '../../domain/display-list.js';
import { minTextPx } from '../../domain/safe-area.js';
import { frameAt, ofKind, SETTLE_AT_MS, visualOf } from '../../../test/support/frames.js';

const CANVASES = ['9:16', '16:9', '1:1'] as const;
const side = (name: string, image: string) => ({
  label: name,
  points: ['$2,000 a month'],
  image,
});
const sides = { left: side('Agency', '/tmp/x/cup.png'), right: side('Reelsmith', 'emoji:🚀') };
const cardsOf = (list: DisplayList) => ofKind(list, 'rect').filter((r) => r.fill === 'neutral');
const label = (list: DisplayList, text: string) =>
  ofKind(list, 'text').find((t) => t.text === text);

/** Every canvas full-screen; split only on 16:9 and 1:1, where pictures are kept (9:16 drops them). */
const KEPT = [
  ...CANVASES.map((c) => [c, 'full-screen'] as const),
  ...(['16:9', '1:1'] as const).map((c) => [c, 'split'] as const),
];

describe('versus pictures', () => {
  it.each(KEPT)(
    'draws each picture above its label inside its card, small enough, on %s %s',
    (canvas, layout) => {
      const visual = visualOf('versus', sides, layout);
      expect(validateVisual(visual, { size: canvasSize(canvas) }).map((i) => i.code)).toEqual([]);
      const list = frameAt(visual, SETTLE_AT_MS, canvas);
      const cards = cardsOf(list);
      const pictures = ofKind(list, 'image');
      expect(pictures.map((p) => p.ref)).toEqual(['/tmp/x/cup.png', 'emoji:1f680']);
      expect(pictures[0]?.fit).toBe('contain');
      for (const [i, name] of ['Agency', 'Reelsmith'].entries()) {
        const [card, pic, text] = [cards[i], pictures[i], label(list, name)];
        if (card === undefined || pic === undefined || text === undefined) throw new Error('gone');
        expect(pic.width).toBe(pic.height);
        expect(pic.width).toBeLessThanOrEqual(
          Math.min(card.width * 0.5, card.height * 0.35) + 1e-6,
        );
        expect(pic.x).toBeGreaterThanOrEqual(card.x);
        expect(pic.x + pic.width).toBeLessThanOrEqual(card.x + card.width);
        expect(pic.y).toBeGreaterThanOrEqual(card.y);
        expect(pic.y + pic.height).toBeLessThanOrEqual(text.y + 1e-6);
        expect(text.y + text.font.sizePx).toBeLessThanOrEqual(card.y + card.height);
      }
    },
  );

  it('keeps the picture at a readable size on a tall frame', () => {
    const list = frameAt(visualOf('versus', sides), SETTLE_AT_MS);
    expect(ofKind(list, 'image')[0]?.width).toBeGreaterThanOrEqual(60);
  });

  it('shows the picture with its side, at the label opacity', () => {
    const early = frameAt(visualOf('versus', sides), 1100);
    const file = ofKind(early, 'image').find((i) => i.ref === '/tmp/x/cup.png');
    expect(file).toBeDefined();
    expect(file?.opacity ?? 1).toBe(label(early, 'Agency')?.opacity ?? 1);
    expect(ofKind(early, 'image')).toHaveLength(1);
  });

  it('draws an icon picture in the text colour so the label keeps the one accent', () => {
    const icon = { ...sides, right: side('Reelsmith', 'icon:rocket') };
    const list = frameAt(visualOf('versus', icon), SETTLE_AT_MS);
    const strokes = ofKind(list, 'path').flatMap((p) => (p.stroke === undefined ? [] : [p.stroke]));
    expect(strokes.length).toBeGreaterThan(0);
    expect(strokes.every((s) => s.color !== 'accent')).toBe(true);
    expect(label(list, 'Reelsmith')?.color).toBe('accent');
  });

  it('shows the picture of a side that waits for its reveal with that side', () => {
    const waiting = visualOf('versus', {
      left: { label: 'Rent', value: '₹18 L', image: '/tmp/x/cup.png' },
      right: { label: 'Buy', value: '₹25 L' },
      actions: [{ atWord: 3, do: 'reveal', target: 'left' }],
    });
    expect(validateVisual(waiting).map((i) => i.code)).toEqual([]);
    expect(ofKind(frameAt(waiting, SETTLE_AT_MS), 'image')).toHaveLength(1);
  });

  it('rejects a bad picture reference', () => {
    const bad = visualOf('versus', { ...sides, left: { label: 'A', image: 'cup.gif' } });
    expect(validateVisual(bad)[0]?.path).toBe('data.left.image');
  });

  describe('with only a label on each side', () => {
    const bare = {
      left: { label: 'Plain', image: 'emoji:😴' },
      right: { label: 'Engaging', image: 'emoji:🔥' },
      highlight: 'right',
    };

    it.each(CANVASES)('keeps both pictures, sized from the room, on %s full-screen', (canvas) => {
      const visual = visualOf('versus', bare, 'full-screen');
      expect(validateVisual(visual, { size: canvasSize(canvas) }).map((i) => i.code)).toEqual([]);
      const list = frameAt(visual, SETTLE_AT_MS, canvas);
      const pictures = ofKind(list, 'image');
      expect(pictures).toHaveLength(2);
      const canvasBox = canvasSize(canvas);
      for (const [i, name] of ['Plain', 'Engaging'].entries()) {
        const [pic, text] = [pictures[i], label(list, name)];
        if (pic === undefined || text === undefined) throw new Error('gone');
        expect(pic.width).toBeGreaterThanOrEqual(2 * minTextPx(canvasBox));
        expect(pic.x).toBeGreaterThanOrEqual(0);
        expect(pic.y).toBeGreaterThanOrEqual(0);
        expect(pic.x + pic.width).toBeLessThanOrEqual(canvasBox.width);
        expect(pic.y + pic.height).toBeLessThanOrEqual(canvasBox.height);
        expect(pic.y + pic.height).toBeLessThanOrEqual(text.y + 1e-6);
      }
    });

    it('keeps a picture on one side only (9:16 full-screen)', () => {
      const one = visualOf('versus', {
        left: { label: 'Plain' },
        right: { label: 'Engaging', image: 'emoji:🔥' },
      });
      expect(validateVisual(one).map((i) => i.code)).toEqual([]);
      expect(ofKind(frameAt(one, SETTLE_AT_MS), 'image')).toHaveLength(1);
    });
  });

  describe('when there is little room', () => {
    const minPicture = 2 * minTextPx(canvasSize('9:16'));
    const dropped = (v: ReturnType<typeof visualOf>) =>
      validateVisual(v).filter((i) => i.code === 'PICTURES_DROPPED');
    const longPoints = ['Two weeks to deliver a draft', 'Three rounds of notes a time'];
    const crowded = (image: boolean) => {
      const one = (name: string) => ({
        label: name,
        points: longPoints,
        ...(image ? { image: '/tmp/x/cup.png' } : {}),
      });
      return visualOf('versus', {
        title: 'Agency or app, which to pick?',
        left: one('Agency'),
        right: one('App'),
      });
    };

    it('drops the pictures and warns when a split frame leaves no room (9:16, one point)', () => {
      const split = visualOf('versus', { left: sides.left, right: sides.right }, 'split');
      const list = frameAt(split, SETTLE_AT_MS);
      expect(ofKind(list, 'image')).toHaveLength(0);
      expect(dropped(split)).toMatchObject([
        {
          severity: 'warning',
          path: 'data',
          hint: 'Use full-screen, or fewer/shorter items, to keep the pictures.',
        },
      ]);
    });

    it('lays a crowded frame out exactly as without images, with one warning', () => {
      expect(dropped(crowded(true))).toHaveLength(1);
      expect(validateVisual(crowded(true)).map((i) => i.code)).not.toContain('TOO_DENSE');
      expect(frameAt(crowded(true), SETTLE_AT_MS).items).toEqual(
        frameAt(crowded(false), SETTLE_AT_MS).items,
      );
    });

    it('never draws a picture smaller than twice the minimum text size', () => {
      const roomy = visualOf('versus', sides);
      expect(dropped(roomy)).toEqual([]);
      for (const pic of ofKind(frameAt(roomy, SETTLE_AT_MS), 'image'))
        expect(pic.width).toBeGreaterThanOrEqual(minPicture);
    });
  });
});
