import { canvasSize, type Canvas } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import type { DisplayText } from '../../domain/display-list.js';
import { estimateTextWidth } from '../../domain/text-fit.js';
import { frameAt, ofKind, SETTLE_AT_MS, visualOf } from '../../../test/support/frames.js';

const CUP = '/tmp/x/cup.png';
const plainItems = [
  { label: 'Agency', value: 2000 },
  { label: 'Freelancer', value: 600 },
  { label: 'Our tool', value: 29, highlight: true },
];
const pictured = [
  { ...plainItems[0], image: CUP },
  { ...plainItems[1] },
  { ...plainItems[2], image: 'icon:rocket' },
];
const withPictures = visualOf('comparison-bars', { title: 'Cost', items: pictured });
const plain = visualOf('comparison-bars', { title: 'Cost', items: plainItems });
const labelOf = (list: ReturnType<typeof frameAt>, text: string): DisplayText | undefined =>
  ofKind(list, 'text').find((t) => t.text === text);

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('expected a value');
  return value;
}

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
const boxOf = ({ x, y, width, height }: Rect): Rect => ({ x, y, width, height });
const textBox = (t: DisplayText): Rect => ({
  x: t.x,
  y: t.y,
  width: estimateTextWidth(t.text, t.font.sizePx),
  height: t.font.sizePx,
});
const intersects = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

interface Board {
  readonly canvas: Canvas;
  readonly layout: 'full-screen' | 'split';
  readonly count: number;
}

/** A board with a picture on every item: no picture touches anything else; bars share a start. */
function checkBoard({ canvas, layout, count }: Board): void {
  const items = Array.from({ length: count }, (_, i) => ({
    label: `Item ${String(i)}`,
    value: (i + 1) * 10,
    image: i % 2 === 0 ? CUP : 'emoji:🔥',
  }));
  const bare = items.map(({ label, value }) => ({ label, value }));
  const noPictures = visualOf('comparison-bars', { title: 'Cost', items: bare }, layout);
  if (validateVisual(noPictures, { size: canvasSize(canvas) }).length > 0) return;
  const visual = visualOf('comparison-bars', { title: 'Cost', items }, layout);
  const list = frameAt(visual, SETTLE_AT_MS, canvas);
  const where = `${canvas} ${layout} ${String(count)}`;
  const pictures = ofKind(list, 'image').map(boxOf);
  expect(pictures, where).toHaveLength(count);
  // The frame's own plates (background, split divider) start at x = 0; bars start after the column.
  const bars = ofKind(list, 'rect').filter((r) => r.x > 0);
  const others = [...bars.map(boxOf), ...ofKind(list, 'text').map(textBox)];
  pictures.forEach((picture, at) => {
    for (const other of [...others, ...pictures.filter((_, k) => k !== at)])
      expect(intersects(picture, other), where).toBe(false);
  });
  expect(new Set(bars.map((r) => r.x)).size, where).toBe(1);
}

const LONG = 'A title that wraps onto two lines';

describe('comparison-bars item pictures', () => {
  it('draws a file picture in a left column as tall as its label-plus-bar band', () => {
    const list = frameAt(withPictures, SETTLE_AT_MS);
    const image = must(ofKind(list, 'image')[0]);
    const base = must(labelOf(frameAt(plain, SETTLE_AT_MS), 'Agency'));
    const bar = must(ofKind(list, 'rect').find((r) => r.y > image.y));
    expect(image).toMatchObject({ ref: CUP, fit: 'contain', x: base.x });
    expect(image.height).toBe(image.width);
    expect(image.height).toBeCloseTo(bar.y + bar.height - must(labelOf(list, 'Agency')).y, 5);
  });

  it('starts every label and bar after the column, pictured row or not', () => {
    const list = frameAt(withPictures, SETTLE_AT_MS);
    const image = must(ofKind(list, 'image')[0]);
    const base = frameAt(plain, SETTLE_AT_MS);
    const labels = plainItems.map((item) => must(labelOf(list, item.label)).x);
    expect(new Set(labels).size).toBe(1);
    expect(labels[0]).toBeGreaterThan(image.x + image.width);
    expect(must(labelOf(base, 'Agency')).x).toBeLessThan(labels[0] ?? 0);
    const bars = ofKind(list, 'rect').slice(1);
    expect(new Set(bars.map((r) => r.x))).toEqual(new Set(labels));
    expect(ofKind(list, 'image')).toHaveLength(1);
  });

  it('keeps the value scale on the narrower track: longest bar is still the largest value', () => {
    const bars = ofKind(frameAt(withPictures, SETTLE_AT_MS), 'rect').slice(1);
    expect(bars.map((r) => r.width)).toEqual([...bars.map((r) => r.width)].sort((a, b) => b - a));
  });

  it('draws an icon picture as glyph items in the text colour, never accent', () => {
    const list = frameAt(withPictures, SETTLE_AT_MS);
    const icon = list.items.filter(
      (i) => i.kind !== 'text' && i.kind !== 'rect' && i.kind !== 'image',
    );
    expect(icon.length).toBeGreaterThan(0);
    expect(JSON.stringify(icon)).not.toContain('accent');
  });

  it('shows the picture with its bar: hidden at the start, fading in as the bar grows', () => {
    const early = ofKind(frameAt(withPictures, 1000), 'image')[0];
    const mid = ofKind(frameAt(withPictures, 1500), 'image')[0];
    const done = ofKind(frameAt(withPictures, SETTLE_AT_MS), 'image')[0];
    expect(early?.opacity ?? 1).toBeLessThan(0.5);
    expect(mid?.opacity ?? 1).toBeLessThan(1);
    expect(done?.opacity ?? 1).toBe(1);
  });

  it('fades the picture with a dimmed bar and waits for its reveal', () => {
    const actions = [{ atWord: 3, do: 'reveal', target: 'Agency' }];
    const visual = visualOf('comparison-bars', { title: 'Cost', items: pictured, actions });
    expect(ofKind(frameAt(visual, 1000 + 3 * 300 - 50), 'image')[0]?.opacity ?? 1).toBeLessThan(
      0.1,
    );
    expect(ofKind(frameAt(visual, 1000 + 4 * 300 + 400), 'image')[0]?.opacity ?? 1).toBe(1);
    const focus = visualOf('comparison-bars', {
      title: 'Cost',
      items: pictured,
      actions: [{ atWord: 1, do: 'focus', target: 'Freelancer' }],
    });
    expect(ofKind(frameAt(focus, 3000), 'image')[0]?.opacity ?? 1).toBeLessThan(1);
  });

  it('validates a 5-item board with a picture on every item on 9:16, 16:9 and 1:1', () => {
    const items = Array.from({ length: 5 }, (_, i) => ({
      label: `Item ${String(i)}`,
      value: i + 1,
      image: i % 2 === 0 ? CUP : 'emoji:🔥',
    }));
    const visual = visualOf('comparison-bars', { title: 'Five', items });
    for (const canvas of ['9:16', '16:9', '1:1'] as Canvas[]) {
      expect(validateVisual(visual, { size: canvasSize(canvas) })).toEqual([]);
      expect(ofKind(frameAt(visual, SETTLE_AT_MS, canvas), 'image').length).toBeGreaterThanOrEqual(
        5,
      );
    }
  });

  it('rejects a bad picture reference', () => {
    const bad = visualOf('comparison-bars', {
      items: [{ label: 'A', value: 1, image: 'cup.gif' }, plainItems[1]],
    });
    expect(validateVisual(bad)[0]).toMatchObject({ code: 'SLOT_INVALID' });
  });

  it('drops every picture, with one warning, when a picture would be under 1.4 x minTextPx', () => {
    const five = Array.from({ length: 5 }, (_, i) => ({
      label: `Item ${String(i)}`,
      value: i + 1,
      image: CUP,
    }));
    const bare = five.map(({ label, value }) => ({ label, value }));
    const dropped = visualOf('comparison-bars', { title: LONG, items: five }, 'split');
    const same = visualOf('comparison-bars', { title: LONG, items: bare }, 'split');
    const warnings = validateVisual(dropped).filter((i) => i.code === 'PICTURES_DROPPED');
    expect(warnings).toEqual([
      {
        severity: 'warning',
        code: 'PICTURES_DROPPED',
        path: 'data',
        message: 'No room for the item pictures here; they are left out.',
        hint: 'Use full-screen, or fewer/shorter items, to keep the pictures.',
      },
    ]);
    expect(frameAt(dropped, SETTLE_AT_MS)).toEqual(frameAt(same, SETTLE_AT_MS));
  });

  it('drops the pictures when a label would only fit without the picture column (9:16)', () => {
    const labels = ['Monthly subscription', 'Freelance designer', 'Agency retainer fee'];
    const bare = labels.map((label, i) => ({ label, value: (i + 1) * 20 }));
    const items = bare.map((item) => ({ ...item, image: CUP }));
    const dropped = visualOf('comparison-bars', { items });
    const same = visualOf('comparison-bars', { items: bare });
    const plainCodes = validateVisual(same).map((i) => [i.code, i.path]);
    const codes = validateVisual(dropped).map((i) => [i.code, i.path]);
    expect(codes.sort()).toEqual([...plainCodes, ['PICTURES_DROPPED', 'data']].sort());
    expect(codes).not.toContainEqual(['TEXT_TOO_LONG', 'data.items[1].label']);
    expect(codes).not.toContainEqual(['TEXT_TOO_LONG', 'data.items[2].label']);
    expect(frameAt(dropped, SETTLE_AT_MS)).toEqual(frameAt(same, SETTLE_AT_MS));
  });

  it('keeps the pictures, without a warning, when the side is at least 1.4 x minTextPx', () => {
    const codes = validateVisual(withPictures).map((i) => i.code);
    expect(codes).not.toContain('PICTURES_DROPPED');
    expect(ofKind(frameAt(withPictures, SETTLE_AT_MS), 'image').length).toBeGreaterThan(0);
  });

  it('overlaps nothing in the settled frame, and bars share one start, on every canvas', () => {
    for (const canvas of ['9:16', '16:9', '1:1'] as Canvas[])
      for (const layout of ['full-screen', 'split'] as const)
        for (const count of [2, 5]) checkBoard({ canvas, layout, count });
  });
});
