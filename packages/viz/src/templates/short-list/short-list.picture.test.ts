import type * as Layout from './list-layout.js';
import { canvasSize } from '@reelsmith/schema';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { frameContext, SETTLED } from '../../application/frame-context.js';
import { motionAt } from '../../domain/motion.js';
import type { VizIssue } from '../../domain/template.js';
import { shortListTemplate } from './short-list.template.js';
import { dropsPictures, withoutPictures } from './list-layout.js';
import { validateVisual } from '../../application/validate-visual.js';
import type { DisplayList } from '../../domain/display-list.js';
import { lineHeight } from '../../domain/text-fit.js';
import {
  frameAt,
  ofKind,
  SETTLE_AT_MS,
  texts,
  visualOf,
  WINDOW,
  WORDS,
} from '../../../test/support/frames.js';

type Layout = 'lower-plate' | 'full-screen' | 'split' | 'behind-speaker';
/**
 * A valid list never has text below the minimum size, so no real frame reaches the drop; the
 * frame tests below make `dropsPictures` see a huge minimum (only inside the drop decision), so
 * the template's own call sites are exercised.
 */
const force = vi.hoisted(() => ({ drop: false }));
vi.mock('./list-layout.js', async (importOriginal) => {
  const original = await importOriginal<typeof Layout>();
  return {
    ...original,
    dropsPictures: (...args: Parameters<typeof original.dropsPictures>) =>
      original.dropsPictures(
        force.drop ? { ...args[0], minTextPx: 1000 } : args[0],
        args[1],
        args[2],
      ),
  };
});

const CUP = '/tmp/x/cup.png';
const pictured = [
  'A',
  { text: 'B', image: 'emoji:🔥' },
  { text: 'C', image: CUP },
  { text: 'D', image: 'icon:rocket' },
];
const list = (data: Record<string, unknown>, layout: Layout = 'lower-plate') =>
  visualOf('short-list', data, layout);

const textOf = (frame: DisplayList, text: string) =>
  ofKind(frame, 'text').find((t) => t.text === text);

const num = (n: number | undefined): number => n ?? 0;

describe('short-list pictures', () => {
  afterEach(() => {
    force.drop = false;
  });

  it('accepts plain strings and { text, image } items together', () => {
    expect(
      validateVisual(list({ items: ['A', { text: 'B', image: 'emoji:🔥' }] }, 'full-screen')),
    ).toEqual([]);
    expect(validateVisual(list({ items: ['A', { text: 'B', image: 'bad.gif' }] }))).not.toEqual([]);
  });

  it('draws the picture as a square 1.3 line heights wide, left of the shifted text', () => {
    const plain = frameAt(list({ items: ['Hook', 'Cut'] }, 'full-screen'), SETTLE_AT_MS);
    const withPic = frameAt(
      list({ items: ['Hook', { text: 'Cut', image: CUP }] }, 'full-screen'),
      SETTLE_AT_MS,
    );
    const [image] = ofKind(withPic, 'image');
    const text = textOf(withPic, 'Cut');
    const plainText = textOf(plain, 'Cut');
    expect(image).toMatchObject({ ref: CUP, fit: 'contain' });
    expect(image?.width).toBe(image?.height);
    expect(num(image?.width)).toBeCloseTo(lineHeight(num(text?.font.sizePx)) * 1.3, 0);
    expect(num(text?.x) - num(image?.x) - num(image?.width)).toBeGreaterThan(0);
    expect(num(text?.x)).toBeGreaterThan(num(plainText?.x));
  });

  it('draws no picture for plain-string items', () => {
    const plain = frameAt(list({ items: ['Hook', 'Cut'] }, 'full-screen'), SETTLE_AT_MS);
    expect(ofKind(plain, 'image')).toEqual([]);
  });

  it('keeps one accent bullet and builds in as spoken for both item forms', () => {
    const settled = frameAt(list({ items: pictured }, 'full-screen'), SETTLE_AT_MS);
    expect(texts(settled)).toEqual(['A', 'B', 'C', 'D']);
    expect(ofKind(settled, 'path').filter((p) => p.fill === 'accent')).toHaveLength(1);
    expect(texts(frameAt(list({ items: pictured }, 'full-screen'), 1000))).toEqual(['A']);
  });

  it('keeps reveals, targets and swapped text working on pictured items', () => {
    const data = {
      items: ['A', { text: 'B', image: CUP }],
      actions: [{ atWord: 2, do: 'reveal', target: '2', text: 'Bee' }],
    };
    expect(validateVisual(list(data, 'full-screen'))).toEqual([]);
    const before = frameAt(list(data, 'full-screen'), 1000);
    expect(ofKind(before, 'image')).toEqual([]);
    expect(texts(frameAt(list(data, 'full-screen'), 2700))).toContain('Bee');
    expect(ofKind(frameAt(list(data, 'full-screen'), 2700), 'image')).toHaveLength(1);
  });

  it('validates 4 pictured items on every canvas and layout', () => {
    const layouts: Layout[] = ['lower-plate', 'behind-speaker', 'split', 'full-screen'];
    for (const canvas of ['9:16', '16:9', '1:1', '4:5', '4:3'] as const)
      for (const layout of layouts)
        expect(
          validateVisual(list({ items: pictured }, layout), { size: canvasSize(canvas) }).filter(
            (issue) => issue.severity === 'error',
          ),
          `${canvas} ${layout}`,
        ).toEqual([]);
  });

  it('drops pictures with a warning when they would be under 1.4 x the minimum text size', () => {
    const warnings: unknown[] = [];
    const ctx = { minTextPx: 100, bodyPx: 100, report: (i: unknown) => warnings.push(i) };
    const block = (sizePx: number) => [{ sizePx }] as never;
    expect(dropsPictures(ctx as never, block(60), true)).toBe(true);
    expect(warnings).toEqual([
      {
        severity: 'warning',
        code: 'PICTURES_DROPPED',
        path: 'data',
        message: 'No room for the item pictures here; they are left out.',
        hint: 'Use full-screen, or fewer/shorter items, to keep the pictures.',
      },
    ]);
    expect(dropsPictures(ctx as never, block(100), true)).toBe(false);
    expect(dropsPictures(ctx as never, block(60), false)).toBe(false);
    expect(withoutPictures([{ text: 'A', image: CUP }, 'B'] as never)).toEqual([
      { text: 'A' },
      'B',
    ]);
  });

  describe('through the template frame', () => {
    const dropped = { severity: 'warning', code: 'PICTURES_DROPPED' };
    const run = (data: unknown, drop: boolean) => {
      force.drop = drop;
      const issues: VizIssue[] = [];
      const request = {
        visual: list({}, 'lower-plate'),
        theme: { id: 'test' },
        size: canvasSize('9:16'),
      };
      const motion = motionAt({ window: WINDOW, words: WORDS }, 2700) ?? SETTLED;
      const base = frameContext({
        ...{ request: { ...request, atMs: 2700, window: WINDOW, words: WORDS }, motion },
        report: (issue) => issues.push(issue),
      });
      const items = shortListTemplate.frame(data, base);
      return { items, issues };
    };
    const texts4 = ['Hook', 'Cut', 'Ask', 'End'];
    const withPics = texts4.map((text) => ({ text, image: CUP }));

    it('lays out as the plain list when the drop is forced', () => {
      const shown = run({ items: withPics }, true);
      const plain = run({ items: texts4 }, true);
      expect(shown.items).toEqual(plain.items);
      expect(ofKind({ items: shown.items }, 'image')).toEqual([]);
      expect(shown.issues.filter((i) => i.code === 'PICTURES_DROPPED')).toEqual([
        expect.objectContaining(dropped),
      ]);
      expect(plain.issues.filter((i) => i.code === 'PICTURES_DROPPED')).toEqual([]);
    });

    it('does the same for the board frame with a reveal action', () => {
      const actions = [{ atWord: 1, do: 'reveal', target: '2' }];
      const shown = run({ items: withPics, actions }, true);
      const plain = run({ items: texts4, actions }, true);
      expect(shown.items).toEqual(plain.items);
      expect(shown.items.length).toBeGreaterThan(0);
      expect(shown.issues.filter((i) => i.code === 'PICTURES_DROPPED')).toHaveLength(1);
    });

    it('keeps the pictures at the real minimum', () => {
      const kept = run({ items: withPics }, false);
      expect(ofKind({ items: kept.items }, 'image').length).toBe(4);
      expect(kept.issues.filter((i) => i.code === 'PICTURES_DROPPED')).toEqual([]);
    });
  });

  it('keeps 4 pictures on a 9:16 lower plate with no warning and no overflow', () => {
    const visual = list({ items: pictured }, 'lower-plate');
    expect(validateVisual(visual)).toEqual([]);
    const frame = frameAt(visual, SETTLE_AT_MS);
    const glyphs = ofKind(frame, 'image').length + ofKind(frame, 'path').length;
    expect(ofKind(frame, 'image').map((i) => i.ref)).toContain(CUP);
    // 4 bullets plus the pictures: an emoji image, a file image and an icon's paths.
    expect(glyphs).toBeGreaterThan(4 + 2);
  });

  it('centres the bullet on its first text line in a pictured row', () => {
    const frame = frameAt(
      list({ items: ['Cold', { text: 'Hook', image: 'emoji:🔥' }, 'Warm'] }),
      SETTLE_AT_MS,
    );
    const hook = num(textOf(frame, 'Hook')?.y);
    const px = num(textOf(frame, 'Hook')?.font.sizePx);
    const [, , cy, r] =
      /^M([\d.-]+),([\d.-]+)A([\d.-]+)/u.exec(ofKind(frame, 'path')[1]?.d ?? '') ?? [];
    const bulletCy = Number(cy);
    expect(Math.abs(bulletCy - (hook + lineHeight(px) / 2))).toBeLessThanOrEqual(1);
    expect(Number(r)).toBeGreaterThan(0);
  });

  it('draws a picture box for every pictured item, glyphs included', () => {
    const frame = frameAt(list({ items: pictured }, 'full-screen'), SETTLE_AT_MS);
    expect(ofKind(frame, 'image').map((i) => i.ref)).toEqual(['emoji:1f525', CUP]);
    // Four bullets, plus the rocket icon's strokes.
    expect(ofKind(frame, 'path').length).toBeGreaterThan(4);
  });

  describe('when the pictures would make a list that fits without them overflow (9:16)', () => {
    const dropped = [['PICTURES_DROPPED', 'data']];
    const check = (texts: string[], layout: Layout, actions?: unknown[]) => {
      const bare = list({ items: texts, ...(actions ? { actions } : {}) }, layout);
      const items = texts.map((text) => ({ text, image: 'icon:rocket' }));
      const withPics = list({ items, ...(actions ? { actions } : {}) }, layout);
      expect(validateVisual(bare)).toEqual([]);
      expect(validateVisual(withPics).map((i) => [i.code, i.path])).toEqual(dropped);
      for (const at of [1000, 1700, SETTLE_AT_MS, 2700])
        expect(frameAt(withPics, at)).toEqual(frameAt(bare, at));
    };

    it('drops them on a full-screen cover whose text would no longer fit', () => {
      check(['Write the hook before filmin', 'Cut every pause over a beat'], 'full-screen');
    });

    it('drops them on a lower plate whose 4 rows would be too tall', () => {
      check(
        ['Hook in one line', 'Cut the pauses', 'Add captions', 'End with an ask'],
        'lower-plate',
      );
    });

    it('drops them the same way on the board frame with a reveal action', () => {
      const actions = [{ atWord: 1, do: 'reveal', target: '2' }];
      check(
        ['Write the hook before filmin', 'Cut every pause over a beat'],
        'full-screen',
        actions,
      );
    });
  });

  it('keeps pictures, with no warning, when they are at least 1.4 x the minimum text size', () => {
    const visual = list({ items: pictured }, 'full-screen');
    expect(validateVisual(visual)).toEqual([]);
    const side = ofKind(frameAt(visual, SETTLE_AT_MS), 'image')[0]?.width ?? 0;
    expect(side).toBeGreaterThanOrEqual(1.4 * Math.ceil(1920 * 0.04));
  });
});
