import { canvasSize, type Canvas } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import type { DisplayText } from '../../domain/display-list.js';
import { lineHeight } from '../../domain/text-fit.js';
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

const LONG = 'A title that wraps onto two lines';

describe('comparison-bars item pictures', () => {
  it('draws a file picture left of its label, side = label row height x 1.4', () => {
    const list = frameAt(withPictures, SETTLE_AT_MS);
    const image = must(ofKind(list, 'image')[0]);
    const base = must(labelOf(frameAt(plain, SETTLE_AT_MS), 'Agency'));
    expect(image).toMatchObject({ ref: CUP, fit: 'contain', x: base.x });
    expect(image.width).toBeCloseTo(lineHeight(base.font.sizePx) * 1.4, 5);
    expect(image.height).toBe(image.width);
  });

  it('shifts only the pictured label right, past the picture', () => {
    const list = frameAt(withPictures, SETTLE_AT_MS);
    const image = must(ofKind(list, 'image')[0]);
    const base = must(labelOf(frameAt(plain, SETTLE_AT_MS), 'Agency'));
    expect(must(labelOf(list, 'Agency')).x).toBeGreaterThanOrEqual(image.x + image.width);
    expect(must(labelOf(list, 'Agency')).x).toBeGreaterThan(base.x);
  });

  it('leaves labels without a picture and every bar length where they were', () => {
    const list = frameAt(withPictures, SETTLE_AT_MS);
    expect(labelOf(list, 'Freelancer')?.x).toBe(
      labelOf(frameAt(plain, SETTLE_AT_MS), 'Freelancer')?.x,
    );
    const widths = (l: typeof list) => ofKind(l, 'rect').map((r) => r.width);
    expect(widths(list)).toEqual(widths(frameAt(plain, SETTLE_AT_MS)));
    expect(ofKind(list, 'image')).toHaveLength(1);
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

  it('drops every picture, with one warning, when a picture would be under 1.5 x minTextPx', () => {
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
        hint: 'Use fewer items or the full-screen layout.',
      },
    ]);
    expect(frameAt(dropped, SETTLE_AT_MS)).toEqual(frameAt(same, SETTLE_AT_MS));
  });

  it('keeps the pictures, without a warning, when the side is at least 1.5 x minTextPx', () => {
    const codes = validateVisual(withPictures).map((i) => i.code);
    expect(codes).not.toContain('PICTURES_DROPPED');
    expect(ofKind(frameAt(withPictures, SETTLE_AT_MS), 'image').length).toBeGreaterThan(0);
  });
});
