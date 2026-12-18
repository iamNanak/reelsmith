import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import type { DisplayItem, DisplayList } from '../../domain/display-list.js';
import { frameAt, ofKind, SETTLE_AT_MS, texts, visualOf } from '../../../test/support/frames.js';

const items = [
  { label: 'Agency', value: 2000 },
  { label: 'Freelancer', value: 600 },
  { label: 'Our tool', value: 29, highlight: true },
];
const base = { title: 'Monthly cost', unit: 'USD', items };
const withActions = (actions: readonly Record<string, unknown>[]) =>
  visualOf('comparison-bars', { ...base, actions });

/** Word i starts at 1000 + 300·i ms; an action eases over itemInMs (350 ms at normal). */
const WORD = (i: number): number => 1000 + i * 300;
const DONE = WORD(4) + 400;

/** The value text drawn right after a label's bar (or track), and that row's items. */
function row(list: DisplayList, label: string): DisplayItem[] {
  const start = list.items.findIndex((i) => i.kind === 'text' && i.text === label);
  const next = list.items.findIndex(
    (i, at) => at > start && i.kind === 'text' && items.some((it) => it.label === i.text),
  );
  return list.items.slice(start, next === -1 ? undefined : next);
}
const valueOf = (list: DisplayList, label: string): string | undefined =>
  row(list, label).flatMap((i) => (i.kind === 'text' ? [i.text] : []))[1];
const barsOf = (list: DisplayList, label: string) =>
  row(list, label).filter((i) => i.kind === 'rect');

describe('comparison-bars with actions', () => {
  it('draws exactly today with no actions or an empty list', () => {
    const plain = visualOf('comparison-bars', base);
    const empty = withActions([]);
    for (const at of [1000, 1500, SETTLE_AT_MS, 3000]) {
      expect(frameAt(empty, at)).toEqual(frameAt(plain, at));
    }
  });

  it('names the item labels as its targets and flags an unknown one', () => {
    const unknown = withActions([{ atWord: 2, do: 'focus', target: 'Nobody' }]);
    expect(validateVisual(unknown)).toContainEqual(
      expect.objectContaining({ code: 'ACTION_TARGET_UNKNOWN' }),
    );
    expect(validateVisual(withActions([{ atWord: 2, do: 'focus', target: 'Agency' }]))).toEqual([]);
  });

  it('shows the label, an empty track and "?" until the word, then grows and counts up', () => {
    const visual = withActions([{ atWord: 3, do: 'reveal', target: 'Agency' }]);
    const before = frameAt(visual, WORD(3) - 50);
    expect(valueOf(before, 'Agency')).toBe('?');
    const track = barsOf(before, 'Agency');
    expect(track).toHaveLength(1);
    expect(track[0]).toMatchObject({ fill: 'neutral', opacity: 0.25 });
    expect(valueOf(before, 'Freelancer')).not.toBe('?');
    const settled = frameAt(visual, DONE);
    expect(valueOf(settled, 'Agency')).toBe('$2,000');
    const full = barsOf(settled, 'Agency').at(-1);
    let last = 0;
    for (let at = WORD(3); at <= DONE; at += 25) {
      const shown = Number((valueOf(frameAt(visual, at), 'Agency') ?? '').replace(/[$,]/gu, ''));
      expect(shown).toBeLessThanOrEqual(2000);
      const bar = barsOf(frameAt(visual, at), 'Agency').find((r) => r.opacity === undefined);
      const width = bar?.kind === 'rect' ? bar.width : 0;
      expect(width).toBeGreaterThanOrEqual(last);
      expect(width).toBeLessThanOrEqual(full?.kind === 'rect' ? full.width : 0);
      last = width;
    }
  });

  it('keeps every row and the bar scale still while values land', () => {
    const visual = withActions([
      { atWord: 2, do: 'reveal', target: 'Agency' },
      { atWord: 3, do: 'reveal', target: 'Our tool' },
      { atWord: 4, do: 'reveal', target: 'Our tool', text: 'Almost free' },
    ]);
    const ys = (list: DisplayList) => ofKind(list, 'text').filter((t) => t.text !== '?');
    const early = frameAt(visual, WORD(2) - 50);
    const late = frameAt(visual, DONE);
    const labelY = (list: DisplayList) =>
      ys(list)
        .filter((t) => items.some((i) => i.label === t.text))
        .map((t) => t.y);
    expect(labelY(late)).toEqual(labelY(early));
    const trackWidth = barsOf(early, 'Agency')[0];
    const agencyBar = barsOf(late, 'Agency').at(-1);
    expect(agencyBar?.kind === 'rect' && agencyBar.width).toBe(
      trackWidth?.kind === 'rect' && trackWidth.width,
    );
  });

  it('swaps a revealed text in but keeps the bar at the data value', () => {
    const visual = withActions([
      { atWord: 2, do: 'reveal', target: 'Our tool' },
      { atWord: 4, do: 'reveal', target: 'Our tool', text: 'Free' },
    ]);
    const shown = frameAt(visual, WORD(4) - 50);
    const swapped = frameAt(visual, DONE);
    expect(valueOf(shown, 'Our tool')).toBe('$29');
    expect(valueOf(swapped, 'Our tool')).toBe('Free');
    const mid = ofKind(frameAt(visual, WORD(4) + 100), 'text');
    const fading = mid.find((t) => t.text === '$29')?.opacity ?? 1;
    expect(fading).toBeLessThan(1);
    expect(mid.find((t) => t.text === 'Free')?.opacity ?? 1).toBeCloseTo(1 - fading);
    expect(barsOf(swapped, 'Our tool')).toEqual(barsOf(shown, 'Our tool'));
  });

  it('a first reveal with text cross-fades from "?" and never shows a counting number', () => {
    const visual = withActions([{ atWord: 3, do: 'reveal', target: 'Our tool', text: 'Free' }]);
    for (let at = WORD(3); at <= DONE; at += 25) {
      const shown = row(frameAt(visual, at), 'Our tool').flatMap((i) =>
        i.kind === 'text' ? [i.text] : [],
      );
      expect(shown.filter((text) => text.includes('$'))).toEqual([]);
    }
    const mid = row(frameAt(visual, WORD(3) + 100), 'Our tool');
    expect(mid.some((i) => i.kind === 'text' && i.text === '?')).toBe(true);
    expect(valueOf(frameAt(visual, DONE), 'Our tool')).toBe('Free');
  });

  it('focus dims the rest; win and lose colour their target to the end', () => {
    const visual = withActions([
      { atWord: 1, do: 'focus', target: 'Freelancer' },
      { atWord: 3, do: 'win', target: 'Our tool' },
      { atWord: 3, do: 'lose', target: 'Agency' },
    ]);
    const focused = frameAt(visual, WORD(2) + 100);
    expect(barsOf(focused, 'Agency')[0]?.opacity).toBeCloseTo(0.35);
    expect(barsOf(focused, 'Freelancer')[0]?.opacity).toBeUndefined();
    const end = frameAt(visual, 3000);
    expect(barsOf(end, 'Our tool')[0]).toMatchObject({ fill: 'win' });
    expect(barsOf(end, 'Agency')[0]).toMatchObject({ fill: 'lose', opacity: 0.35 });
    const fills = ofKind(end, 'rect').map((r) => r.fill);
    expect(fills.filter((f) => f === 'accent')).toHaveLength(0);
  });

  it('a title replaces the title and clears the focus; a pill shows under the bars', () => {
    const visual = withActions([
      { atWord: 1, do: 'focus', target: 'Agency' },
      { atWord: 3, do: 'title', text: 'Per year' },
      { atWord: 4, do: 'pill', text: '70x cheaper' },
    ]);
    const before = frameAt(visual, WORD(3) - 50);
    expect(texts(before)).toContain('Monthly cost');
    expect(texts(before)).not.toContain('70x cheaper');
    const after = frameAt(visual, DONE);
    expect(texts(after)).toContain('Per year');
    expect(texts(after)).not.toContain('Monthly cost');
    expect(barsOf(after, 'Freelancer')[0]?.opacity).toBeUndefined();
    const pill = ofKind(after, 'rect').at(-1);
    const lastBar = barsOf(after, 'Our tool')[0];
    expect(pill).toMatchObject({ fill: 'win' });
    expect(texts(after).at(-1)).toBe('70x cheaper');
    if (pill === undefined || lastBar?.kind !== 'rect') throw new Error('missing items');
    expect(pill.y).toBeGreaterThan(lastBar.y + lastBar.height);
  });

  it('flags a revealed text too wide to sit beside the bars', () => {
    const visual = withActions([
      { atWord: 2, do: 'reveal', target: 'Agency', text: 'Far too much money a month' },
    ]);
    expect(validateVisual(visual)).toContainEqual(
      expect.objectContaining({ code: 'TEXT_TOO_LONG', path: 'data.actions[0].text' }),
    );
  });

  it('flags a repeated label only when actions target the labels', () => {
    const twins = [
      { label: 'Agency', value: 2000 },
      { label: 'Agency', value: 600 },
    ];
    const acted = visualOf('comparison-bars', {
      items: twins,
      actions: [{ atWord: 2, do: 'focus', target: 'Agency' }],
    });
    expect(validateVisual(acted)).toContainEqual(
      expect.objectContaining({ code: 'DUPLICATE_LABEL', path: 'data.items[1].label' }),
    );
    const plain = visualOf('comparison-bars', { items: twins });
    expect(validateVisual(plain).map((i) => i.code)).not.toContain('DUPLICATE_LABEL');
    const empty = visualOf('comparison-bars', { items: twins, actions: [] });
    expect(validateVisual(empty).map((i) => i.code)).not.toContain('DUPLICATE_LABEL');
  });
});
