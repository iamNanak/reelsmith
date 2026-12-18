import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import type { DisplayList, DisplayRect, DisplayText } from '../../domain/display-list.js';
import { frameAt, ofKind, SETTLE_AT_MS, texts, visualOf } from '../../../test/support/frames.js';

/** Word i of the test words starts at 1000 + 300 i ms; an action has eased in 450 ms later. */
const at = (word: number): number => 1000 + 300 * word;
const after = (word: number): number => at(word) + 450;

const rentBuy = {
  title: 'Rent or buy? (5 years)',
  left: { label: 'Rent', value: '₹18 L' },
  right: { label: 'Buy', value: '₹25 L' },
};
const board = (actions: unknown[], data: Record<string, unknown> = rentBuy) =>
  visualOf('versus', { ...data, actions });

const text = (list: DisplayList, value: string): DisplayText | undefined =>
  ofKind(list, 'text').find((t) => t.text === value);
const opacity = (list: DisplayList, value: string): number => text(list, value)?.opacity ?? 1;
const rects = (list: DisplayList, fill: DisplayRect['fill']) =>
  ofKind(list, 'rect').filter((r) => r.fill === fill);
/** The value boxes: neutral rects drawn at 0.3 (the cards are at 0.2). */
const valueBoxes = (list: DisplayList) =>
  rects(list, 'neutral').filter((r) => Math.abs((r.opacity ?? 1) / 0.3 - 1) < 1e-9);

describe('versus values', () => {
  it('shows each side value in a box under its name, without actions too', () => {
    const plain = visualOf('versus', rentBuy);
    expect(validateVisual(plain)).toEqual([]);
    const settled = frameAt(plain, SETTLE_AT_MS);
    expect(texts(settled)).toEqual([
      'Rent or buy? (5',
      'years)',
      'Rent',
      '₹18 L',
      'vs',
      'Buy',
      '₹25 L',
    ]);
    expect(valueBoxes(settled)).toHaveLength(2);
    const [label, value] = [text(settled, 'Rent'), text(settled, '₹18 L')];
    expect(value?.y ?? 0).toBeGreaterThan(label?.y ?? Infinity);
  });

  it('rejects a value over 12 characters and names left and right as targets', () => {
    const long = { ...rentBuy, left: { label: 'Rent', value: '₹18,00,000 a year' } };
    expect(validateVisual(visualOf('versus', long))[0]?.path).toBe('data.left.value');
    const unknown = board([{ atWord: 1, do: 'focus', target: 'middle' }]);
    expect(validateVisual(unknown).map((i) => i.code)).toContain('ACTION_TARGET_UNKNOWN');
    expect(validateVisual(board([{ atWord: 1, do: 'focus', target: 'right' }]))).toEqual([]);
  });
});

describe('versus actions', () => {
  const reveals = [
    { atWord: 1, do: 'reveal', target: 'left' },
    { atWord: 2, do: 'reveal', target: 'right' },
  ];

  it('shows "?" until a side is revealed, then pops its value in (pop on the value only)', () => {
    const visual = board(reveals);
    const early = frameAt(visual, at(1) - 50);
    expect(texts(early)).toEqual(['Rent or buy? (5', 'years)', 'Rent', '?', 'vs', 'Buy', '?']);
    const popping = frameAt(visual, at(1) + 150);
    const value = text(popping, '₹18 L');
    expect(value?.transform?.scale).toBeGreaterThan(0);
    expect(value?.transform?.scale).toBeLessThanOrEqual(1.12);
    expect(text(popping, 'Rent')?.transform).toBeUndefined();
    expect(opacity(popping, '?')).toBeLessThan(1);
    const settled = frameAt(visual, after(2));
    expect(texts(settled)).toEqual([
      'Rent or buy? (5',
      'years)',
      'Rent',
      '₹18 L',
      'vs',
      'Buy',
      '₹25 L',
    ]);
    expect(text(settled, '₹25 L')?.transform).toBeUndefined();
  });

  it('keeps every box and card still while values land (sized for the widest text)', () => {
    const visual = board([
      ...reveals,
      { atWord: 5, do: 'reveal', target: 'left', text: '₹1,40,000' },
    ]);
    const shapes = (ms: number) =>
      ofKind(frameAt(visual, ms), 'rect').map((r) => ({ ...r, opacity: undefined }));
    expect(shapes(at(1) - 50)).toEqual(shapes(after(2)));
    expect(shapes(after(2))).toEqual(shapes(after(5)));
    const [box] = valueBoxes(frameAt(visual, after(5)));
    const [narrow] = valueBoxes(frameAt(board(reveals), after(2)));
    expect(box?.width ?? 0).toBeGreaterThan(narrow?.width ?? Infinity);
  });

  it('dims the other side to 0.35 on focus', () => {
    const settled = frameAt(board([{ atWord: 2, do: 'focus', target: 'right' }]), after(4));
    expect(opacity(settled, 'Rent')).toBeCloseTo(0.35);
    expect(opacity(settled, '₹18 L')).toBeCloseTo(0.35);
    expect(opacity(settled, 'Buy')).toBe(1);
    expect(opacity(settled, '₹25 L')).toBe(1);
  });

  it('fills the winner value box with win and tints and dims the loser', () => {
    const visual = board([
      { atWord: 3, do: 'win', target: 'right' },
      { atWord: 3, do: 'lose', target: 'left' },
    ]);
    const settled = frameAt(visual, after(3));
    expect(rects(settled, 'win')).toHaveLength(1);
    expect(rects(settled, 'win')[0]?.opacity ?? 1).toBe(1);
    expect(text(settled, '₹25 L')?.color).toBe('background');
    expect(rects(settled, 'lose')).toHaveLength(1);
    expect(opacity(settled, 'Rent')).toBeCloseTo(0.35);
    expect(ofKind(settled, 'text').filter((t) => t.color === 'accent')).toEqual([]);
  });

  it('drops the accent from a toned side: lose right with highlight right', () => {
    const data = { ...rentBuy, highlight: 'right' };
    const visual = board([{ atWord: 5, do: 'lose', target: 'right' }], data);
    const before = frameAt(visual, at(5) - 50);
    expect(text(before, 'Buy')?.color).toBe('accent');
    const settled = frameAt(visual, after(5));
    const right = ofKind(settled, 'text').filter((t) => ['Buy', '₹25 L'].includes(t.text));
    expect(right).toHaveLength(2);
    expect(right.filter((t) => t.color === 'accent')).toEqual([]);
    expect(text(settled, 'Buy')?.color).toBe('text');
    expect(rects(settled, 'lose')).toHaveLength(1);
  });

  it('tints the cards when the sides have no values', () => {
    const names = { left: { label: 'Old way' }, right: { label: 'New way' } };
    const visual = board([{ atWord: 2, do: 'win', target: 'left' }], names);
    expect(validateVisual(visual)).toEqual([]);
    const settled = frameAt(visual, after(2));
    expect(texts(settled)).toEqual(['Old way', 'vs', 'New way']);
    expect(rects(settled, 'win')).toHaveLength(1);
  });

  it('shows the pill under the cards from its word', () => {
    const visual = board([{ atWord: 3, do: 'pill', text: 'Renting cheaper by ₹7 L' }]);
    const pillLines = (list: DisplayList) =>
      ofKind(list, 'text').filter((t) => t.color === 'background');
    expect(pillLines(frameAt(visual, at(3) - 50))).toEqual([]);
    const settled = frameAt(visual, after(3));
    const [pill] = rects(settled, 'win');
    const cardsBottom = Math.max(...rects(settled, 'neutral').map((r) => r.y + r.height));
    expect(pill?.y ?? 0).toBeGreaterThan(cardsBottom);
    expect(
      pillLines(settled)
        .map((t) => t.text)
        .join(' '),
    ).toBe('Renting cheaper by ₹7 L');
    expect(pillLines(settled)[0]?.y ?? 0).toBeGreaterThan(pill?.y ?? Infinity);
  });

  it('cross-fades a second pill from the first', () => {
    const visual = board([
      { atWord: 2, do: 'pill', text: 'Renting cheaper' },
      { atWord: 4, do: 'pill', text: 'Buying cheaper' },
    ]);
    const swapping = texts(frameAt(visual, at(4) + 100));
    expect(swapping).toContain('Renting cheaper');
    expect(swapping).toContain('Buying cheaper');
    expect(texts(frameAt(visual, after(4)))).not.toContain('Renting cheaper');
  });

  it('swaps the title and the values for the next scenario, and the winner flips', () => {
    const visual = board([
      ...reveals,
      { atWord: 3, do: 'win', target: 'left' },
      { atWord: 3, do: 'lose', target: 'right' },
      { atWord: 4, do: 'title', text: 'Over 10 years?' },
      { atWord: 4, do: 'reveal', target: 'left', text: '₹40 L' },
      { atWord: 4, do: 'reveal', target: 'right', text: '₹33 L' },
      { atWord: 5, do: 'win', target: 'right' },
      { atWord: 5, do: 'lose', target: 'left' },
    ]);
    const swapping = frameAt(visual, at(4) + 100);
    expect(opacity(swapping, 'Over 10 years?')).toBeLessThan(1);
    expect(opacity(swapping, '₹18 L')).toBeLessThan(1);
    const next = frameAt(visual, after(5));
    expect(texts(next)).toEqual(['Over 10 years?', 'Rent', '₹40 L', 'vs', 'Buy', '₹33 L']);
    expect(text(next, '₹33 L')?.color).toBe('background');
    expect(opacity(next, 'Rent')).toBeCloseTo(0.35);
  });

  it('cross-fades a second swap from the first swapped value, not the data value', () => {
    const visual = board([
      { atWord: 2, do: 'reveal', target: 'left', text: '₹40 L' },
      { atWord: 4, do: 'reveal', target: 'left', text: '₹60 L' },
    ]);
    const swapping = texts(frameAt(visual, at(4) + 100));
    expect(swapping).toContain('₹40 L');
    expect(swapping).toContain('₹60 L');
    expect(swapping).not.toContain('₹18 L');
  });

  it('leaves "?" up, without crashing, when the reveal word is never spoken', () => {
    const visual = board([{ atWord: 40, do: 'reveal', target: 'left' }]);
    expect(texts(frameAt(visual, after(5)))).toContain('?');
  });
});
