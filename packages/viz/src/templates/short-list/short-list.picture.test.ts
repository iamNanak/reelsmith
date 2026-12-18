import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { dropsPictures, withoutPictures } from './list-layout.js';
import { validateVisual } from '../../application/validate-visual.js';
import type { DisplayList } from '../../domain/display-list.js';
import { lineHeight } from '../../domain/text-fit.js';
import { frameAt, ofKind, SETTLE_AT_MS, texts, visualOf } from '../../../test/support/frames.js';

type Layout = 'lower-plate' | 'full-screen' | 'split' | 'behind-speaker';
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
    expect(withoutPictures([{ text: 'A', image: CUP }, 'B'] as never)).toEqual(['A', 'B']);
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

  it('draws a picture box for every pictured item, glyphs included', () => {
    const frame = frameAt(list({ items: pictured }, 'full-screen'), SETTLE_AT_MS);
    expect(ofKind(frame, 'image').map((i) => i.ref)).toEqual(['emoji:1f525', CUP]);
    // Four bullets, plus the rocket icon's strokes.
    expect(ofKind(frame, 'path').length).toBeGreaterThan(4);
  });

  it('keeps pictures, with no warning, when they are at least 1.4 x the minimum text size', () => {
    const visual = list({ items: pictured }, 'full-screen');
    expect(validateVisual(visual)).toEqual([]);
    const side = ofKind(frameAt(visual, SETTLE_AT_MS), 'image')[0]?.width ?? 0;
    expect(side).toBeGreaterThanOrEqual(1.4 * Math.ceil(1920 * 0.04));
  });
});
