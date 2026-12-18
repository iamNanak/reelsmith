import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import type { DisplayItem, DisplayList, DisplayText } from '../../domain/display-list.js';
import { visualActiveRange } from '../../domain/motion.js';
import {
  frameAt,
  ofKind,
  SETTLE_AT_MS,
  texts,
  visualOf,
  WINDOW,
  WORDS,
} from '../../../test/support/frames.js';
import { buildUpTableTemplate } from './build-up-table.template.js';

const data = {
  title: '₹1 crore buys…',
  columns: ['Delhi', 'Pune'],
  rows: [
    { label: 'Flat', cells: ['1BHK', '3BHK'] },
    { label: 'Gym', cells: ['No', 'Yes'] },
  ],
};

/** Words w0–w5 start at 1000 + 300 i ms; one reveal per cell on w1–w4. */
const reveals = [
  { atWord: 1, do: 'reveal', target: '1.1' },
  { atWord: 2, do: 'reveal', target: '1.2' },
  { atWord: 3, do: 'reveal', target: '2.1' },
  { atWord: 4, do: 'reveal', target: '2.2' },
];
const wordAt = (i: number): number => 1000 + i * 300;
const range = visualActiveRange({ window: WINDOW, words: WORDS });

function visible(list: DisplayList): DisplayText[] {
  return ofKind(list, 'text').filter((t) => (t.opacity ?? 1) > 0.05);
}

function firstSeen(visual: ReturnType<typeof visualOf>, text: string): number {
  for (let t = range.startMs; t < range.endMs; t += 20) {
    if (visible(frameAt(visual, t)).some((item) => item.text === text)) return t;
  }
  return Number.POSITIVE_INFINITY;
}

function colorOf(item: DisplayItem): string | undefined {
  switch (item.kind) {
    case 'path':
      return item.stroke?.color ?? item.fill;
    case 'rect':
      return item.fill;
    case 'text':
      return item.color;
    case 'image':
      return undefined;
  }
}

const accentCount = (items: readonly DisplayItem[]): number =>
  items.filter((item) => colorOf(item) === 'accent').length;

describe('build-up-table', () => {
  it('shows every cell at the entrance without actions, and no "?"', () => {
    const visual = visualOf('build-up-table', data);
    const early = texts(frameAt(visual, range.startMs + 100));
    expect(early).toEqual([
      '₹1 crore buys…',
      'Delhi',
      'Pune',
      'Flat',
      '1BHK',
      '3BHK',
      'Gym',
      'No',
      'Yes',
    ]);
    expect(texts(frameAt(visual, SETTLE_AT_MS))).toEqual(early);
    expect(accentCount(frameAt(visual, SETTLE_AT_MS).items)).toBe(0);
  });

  it('waits as "?" and fills each cell in the order its word is spoken', () => {
    const visual = visualOf('build-up-table', { ...data, actions: reveals });
    expect(texts(frameAt(visual, wordAt(1) - 50)).filter((t) => t === '?')).toHaveLength(4);
    const seen = ['1BHK', '3BHK', 'No', 'Yes'].map((text) => firstSeen(visual, text));
    seen.forEach((t, i) => {
      expect(t).toBeGreaterThanOrEqual(wordAt(i + 1));
      expect(t).toBeLessThan(wordAt(i + 1) + 100);
    });
    expect(texts(frameAt(visual, SETTLE_AT_MS + 600)).filter((t) => t === '?')).toEqual([]);
  });

  it('outlines only the cell being filled, in the one accent, then fades it', () => {
    const visual = visualOf('build-up-table', { ...data, actions: reveals });
    const outlines = (t: number) =>
      ofKind(frameAt(visual, t), 'path').filter((p) => (p.opacity ?? 1) > 0);
    expect(outlines(wordAt(1) + 200)).toHaveLength(1);
    expect(outlines(wordAt(4) + 1200)).toEqual([]);
    for (let t = range.startMs; t < range.endMs; t += 40) {
      expect(accentCount(frameAt(visual, t).items)).toBeLessThanOrEqual(1);
    }
  });

  it('pops the landing value with a peak of at most 1.12', () => {
    const visual = visualOf('build-up-table', { ...data, actions: reveals });
    let peak = 1;
    for (let t = wordAt(1); t < wordAt(1) + 500; t += 10) {
      const value = ofKind(frameAt(visual, t), 'text').find((i) => i.text === '1BHK');
      peak = Math.max(peak, value?.transform?.scale ?? 1);
    }
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(1.12);
  });

  it('keeps every cell box in place while values land', () => {
    const visual = visualOf('build-up-table', { ...data, actions: reveals });
    const boxes = (t: number) =>
      ofKind(frameAt(visual, t), 'rect').map((r) => [r.x, r.y, r.width, r.height]);
    expect(boxes(wordAt(1) - 50)).toEqual(boxes(SETTLE_AT_MS + 600));
  });

  it('dims the other cells on focus and colours a winner', () => {
    const actions = [
      { atWord: 1, do: 'focus', target: '2.2' },
      { atWord: 2, do: 'win', target: '2.2' },
    ];
    const list = frameAt(visualOf('build-up-table', { ...data, actions }), SETTLE_AT_MS + 600);
    const cell = (text: string) => ofKind(list, 'text').find((t) => t.text === text);
    expect(cell('1BHK')?.opacity).toBeCloseTo(0.35);
    expect(cell('Yes')?.opacity ?? 1).toBe(1);
    expect(cell('Yes')?.color).toBe('background');
    expect(ofKind(list, 'rect').some((r) => r.fill === 'win')).toBe(true);
  });

  it('replaces the title and shows a pill on their words', () => {
    const actions = [
      { atWord: 1, do: 'title', text: 'Pune wins' },
      { atWord: 2, do: 'pill', text: '3x the room' },
    ];
    const visual = visualOf('build-up-table', { ...data, actions });
    expect(texts(frameAt(visual, wordAt(1) - 50))).not.toContain('3x the room');
    const settled = visible(frameAt(visual, SETTLE_AT_MS + 600)).map((t) => t.text);
    expect(settled).toContain('Pune wins');
    expect(settled).toContain('3x the room');
    expect(settled).not.toContain('₹1 crore buys…');
  });

  it('cross-fades a cell to a later reveal text, sized for it from the start', () => {
    const actions = [
      { atWord: 1, do: 'reveal', target: '1.1' },
      { atWord: 3, do: 'reveal', target: '1.1', text: '2BHK+' },
    ];
    const visual = visualOf('build-up-table', { ...data, actions });
    const mid = visible(frameAt(visual, wordAt(3) + 60)).map((t) => t.text);
    expect(mid).toEqual(expect.arrayContaining(['1BHK', '2BHK+']));
    const end = visible(frameAt(visual, SETTLE_AT_MS + 600)).map((t) => t.text);
    expect(end).toContain('2BHK+');
    expect(end).not.toContain('1BHK');
    const rects = (t: number) => ofKind(frameAt(visual, t), 'rect').map((r) => r.width);
    expect(rects(wordAt(1) - 50)).toEqual(rects(SETTLE_AT_MS + 600));
  });

  it('pops the new text of a later reveal with text, as on the first reveal', () => {
    const actions = [
      { atWord: 1, do: 'reveal', target: '1.1' },
      { atWord: 3, do: 'reveal', target: '1.1', text: '2BHK+' },
    ];
    const visual = visualOf('build-up-table', { ...data, actions });
    let peak = 1;
    for (let t = wordAt(3); t < wordAt(3) + 500; t += 10) {
      const value = ofKind(frameAt(visual, t), 'text').find((i) => i.text === '2BHK+');
      peak = Math.max(peak, value?.transform?.scale ?? 1);
    }
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(1.12);
  });

  it('shows "?" on an empty cell until a reveal brings it text; stays empty without one', () => {
    const empty = { ...data, rows: [data.rows[0], { label: 'Gym', cells: ['', ''] }] };
    const actions = [
      { atWord: 3, do: 'reveal', target: '2.1', text: 'Soon' },
      { atWord: 3, do: 'reveal', target: '2.2' },
    ];
    const visual = visualOf('build-up-table', { ...empty, actions });
    expect(texts(frameAt(visual, wordAt(3) - 50)).filter((t) => t === '?')).toHaveLength(1);
    const end = texts(frameAt(visual, SETTLE_AT_MS + 600));
    expect(end).toContain('Soon');
    expect(end).not.toContain('?');
  });

  it('reserves the title room by its drawn lines, not its length, so a new title never overlaps', () => {
    const own = 'aaaaaaa aaaaaaa aaaaaaa aaaaaaa aaaaaaa';
    const next = 'WWWWW WWWWW WWWWW WWWWW WWWWW WWWWW';
    expect(next.length).toBeLessThan(own.length);
    const actions = [{ atWord: 1, do: 'title', text: next }];
    const visual = visualOf('build-up-table', { ...data, title: own, actions });
    const list = frameAt(visual, SETTLE_AT_MS + 600, '16:9');
    const titleLines = visible(list).filter((t) => t.text.startsWith('W'));
    expect(titleLines.length).toBe(2);
    const header = ofKind(list, 'text').find((t) => t.text === 'Delhi');
    const bottom = Math.max(...titleLines.map((t) => t.y + t.font.sizePx));
    expect(bottom).toBeLessThanOrEqual(header?.y ?? 0);
  });

  it('keeps the text of a winning cell readable while the tint eases in', () => {
    const actions = [{ atWord: 4, do: 'win', target: '2.2' }];
    const visual = visualOf('build-up-table', { ...data, actions });
    const yes = (t: number) => ofKind(frameAt(visual, t), 'text').find((i) => i.text === 'Yes');
    expect(yes(wordAt(4) + 20)?.color).toBe('text');
    expect(yes(SETTLE_AT_MS + 600)?.color).toBe('background');
  });

  it('draws an empty cell as a box with no text', () => {
    const empty = { ...data, rows: [data.rows[0], { label: 'Gym', cells: ['', 'Yes'] }] };
    const list = frameAt(visualOf('build-up-table', empty), SETTLE_AT_MS);
    // The first rect is the wrapper's backdrop.
    expect(ofKind(list, 'rect').slice(1)).toHaveLength(4);
    expect(texts(list)).not.toContain('');
  });

  it('stacks long labels over their cells on a tall frame and keeps the grid on a wide one', () => {
    const long = {
      ...data,
      rows: [{ label: 'Rent per month', cells: ['₹45k', '₹25k'] }, data.rows[1]],
    };
    const visual = visualOf('build-up-table', long);
    expect(validateVisual(visual)).toEqual([]);
    const labelAbove = (canvas: '9:16' | '16:9') => {
      const list = frameAt(visual, SETTLE_AT_MS, canvas);
      const label = ofKind(list, 'text').find((t) => t.text === 'Rent per month');
      const value = ofKind(list, 'text').find((t) => t.text === '₹45k');
      return (label?.y ?? 0) < (value?.y ?? 0) - (label?.font.sizePx ?? 0);
    };
    expect(labelAbove('9:16')).toBe(true);
    expect(labelAbove('16:9')).toBe(false);
  });

  it('names the expected cell count and caps text lengths', () => {
    const short = { ...data, rows: [data.rows[0], { label: 'Gym', cells: ['No'] }] };
    expect(validateVisual(visualOf('build-up-table', short))[0]).toMatchObject({
      code: 'SLOT_INVALID',
      path: 'data.rows[1].cells',
      message: 'needs exactly 2 cells, one per column (Delhi, Pune); use "" for an empty cell',
    });
    const longLabel = {
      ...data,
      rows: [{ label: 'A very long row label', cells: ['1', '2'] }, data.rows[1]],
    };
    expect(validateVisual(visualOf('build-up-table', longLabel))[0]).toMatchObject({
      code: 'SLOT_INVALID',
      path: 'data.rows[0].label',
      message: 'must be at most 16 characters',
    });
    const wide = {
      columns: ['A', 'B', 'C'],
      rows: [
        { label: 'WWWWWWWWWWWWWWWW', cells: ['WWWWWWWWWW', 'WWWWWWWWWW', 'WWWWWWWWWW'] },
        { label: 'B', cells: ['1', '2', '3'] },
      ],
    };
    expect(validateVisual(visualOf('build-up-table', wide)).map((i) => i.code)).toContain(
      'TEXT_TOO_LONG',
    );
  });

  it('is too dense with more than 2 rows on a lower plate', () => {
    const five = {
      columns: ['A', 'B'],
      rows: Array.from({ length: 5 }, (_, i) => ({ label: `R${String(i)}`, cells: ['1', '2'] })),
    };
    const issues = validateVisual(visualOf('build-up-table', five, 'lower-plate'), {
      size: canvasSize('1:1'),
    });
    expect(issues.map((i) => i.code)).toContain('TOO_DENSE');
    expect(validateVisual(visualOf('build-up-table', five), { size: canvasSize('1:1') })).toEqual(
      [],
    );
  });

  it('offers every cell as a target and reports unknown ones', () => {
    expect(buildUpTableTemplate.actionTargets?.(data)).toEqual(['1.1', '1.2', '2.1', '2.2']);
    const wrong = { ...data, actions: [{ atWord: 1, do: 'reveal', target: '3.1' }] };
    expect(validateVisual(visualOf('build-up-table', wrong)).map((i) => i.code)).toContain(
      'ACTION_TARGET_UNKNOWN',
    );
  });
});
