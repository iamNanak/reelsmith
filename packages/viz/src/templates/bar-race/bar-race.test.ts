import type { Canvas } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import type { DisplayItem } from '../../domain/display-list.js';
import { EXIT_MS, HOLD_MS, LEAD_MS } from '../../domain/motion.js';
import { estimateTextWidth } from '../../domain/text-fit.js';
import { formatForSpeech } from '../../domain/number-format.js';
import { frameAt, ofKind, texts, visualOf } from '../../../test/support/frames.js';

const items = [
  { label: 'Us', highlight: true },
  { label: 'Rival A' },
  { label: 'Rival B' },
  { label: 'Rival C' },
];
const frames = [
  { label: '2021', values: [20, 60, 45, 30] },
  { label: '2022', values: [40, 62, 50, 38] },
  { label: '2023', values: [70, 66, 55, 41] },
  { label: '2024', values: [120, 70, 58, 44] },
];
const data = { title: 'Monthly users', unit: 'k', items, frames };
const visual = visualOf('bar-race', data);

/** Local exitStartMs of the test visual, as an output time. */
const START_MS = Math.max(0, 1000 - LEAD_MS);
const EXIT_AT_MS = 2760 + HOLD_MS - EXIT_MS;

describe('bar-race', () => {
  it('holds the last frame from exitStartMs − 600 ms', () => {
    const shown = texts(frameAt(visual, EXIT_AT_MS));
    for (const value of frames[3]?.values ?? []) {
      expect(shown).toContain(formatForSpeech(value, 'k'));
    }
    expect(EXIT_AT_MS).toBeGreaterThan(START_MS);
  });

  it('shows the label of the current frame', () => {
    expect(texts(frameAt(visual, EXIT_AT_MS))).toContain('2024');
    expect(texts(frameAt(visual, START_MS + 1))).toContain('2021');
  });

  it('draws only the highlighted bar in the accent colour', () => {
    const bars = ofKind(frameAt(visual, EXIT_AT_MS), 'rect').slice(1);
    expect(bars.map((b) => b.fill)).toEqual(['accent', 'neutral', 'neutral', 'neutral']);
  });

  it('accents the largest final bar when none is marked', () => {
    const plain = visualOf('bar-race', {
      items: [{ label: 'A' }, { label: 'B' }],
      frames: [
        { label: '1', values: [5, 1] },
        { label: '2', values: [2, 9] },
      ],
    });
    const bars = ofKind(frameAt(plain, EXIT_AT_MS), 'rect').slice(1);
    expect(bars.map((b) => b.fill)).toEqual(['neutral', 'accent']);
  });

  it('rejects one frame and points to comparison-bars', () => {
    const one = visualOf('bar-race', { items, frames: [frames[0]] });
    const issue = validateVisual(one)[0];
    expect(issue?.code).toBe('SLOT_INVALID');
    expect(issue?.message).toContain('comparison-bars');
  });

  it('rejects a values list of the wrong length at the frame it is in', () => {
    const bad = visualOf('bar-race', {
      items,
      frames: [frames[0], { label: '2022', values: [1, 2] }],
    });
    expect(validateVisual(bad)[0]).toMatchObject({
      code: 'SLOT_INVALID',
      path: 'data.frames[1].values',
      message: 'give one value per item, in the order of items',
    });
  });

  it('reports TOO_DENSE for 8 bars under a two-line title behind the speaker', () => {
    const eight = Array.from({ length: 8 }, (_, i) => ({ label: `Item ${String(i)}` }));
    const dense = visualOf(
      'bar-race',
      {
        title: 'A title that wraps onto two lines',
        items: eight,
        frames: [
          { label: '2021', values: eight.map((_, i) => i + 1) },
          { label: '2022', values: eight.map((_, i) => 8 - i) },
        ],
      },
      'behind-speaker',
    );
    expect(validateVisual(dense).map((i) => i.code)).toContain('TOO_DENSE');
  });

  describe('frame label placement', () => {
    interface Rect {
      x: number;
      y: number;
      w: number;
      h: number;
    }
    const near = [
      { label: '2023', values: [60, 90, 70] },
      { label: '2024', values: [100, 99, 98] },
    ];
    const nearItems = [{ label: 'Alpha' }, { label: 'Beta' }, { label: 'Gamma' }];
    const hit = (a: Rect, b: Rect): boolean =>
      a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

    interface Boxed {
      box: Rect;
      label: boolean;
    }

    function boxOf(item: DisplayItem, plate: DisplayItem | undefined): Boxed | undefined {
      if (item.kind === 'rect' && item !== plate) {
        return { box: { x: item.x, y: item.y, w: item.width, h: item.height }, label: false };
      }
      if (item.kind !== 'text') return undefined;
      const w = estimateTextWidth(item.text, item.font.sizePx);
      const x = item.align === 'right' ? item.x - w : item.x;
      return {
        box: { x, y: item.y, w, h: item.font.sizePx },
        label: near.some((f) => f.label === item.text),
      };
    }

    function overlapsAt(spec: ReturnType<typeof visualOf>, canvas: Canvas, atMs: number): number {
      const list = frameAt(spec, atMs, canvas);
      const plate = ofKind(list, 'rect')[0];
      const boxes = list.items.flatMap((i) => boxOf(i, plate) ?? []);
      const label = boxes.filter((b) => b.label);
      expect(label.length).toBeGreaterThan(0);
      const others = boxes.filter((b) => !b.label);
      return label.flatMap((l) => others.filter((b) => hit(l.box, b.box))).length;
    }

    function overlaps(spec: ReturnType<typeof visualOf>, canvas: Canvas): number {
      let count = 0;
      for (let t = 800; t <= 3560; t += 100) count += overlapsAt(spec, canvas, t);
      return count;
    }

    for (const canvas of ['9:16', '16:9'] as const) {
      for (const title of [undefined, 'Top three']) {
        it(`the frame label never overlaps a bar or value (${canvas}, ${title ?? 'no title'})`, () => {
          const spec = visualOf('bar-race', { title, items: nearItems, frames: near });
          expect(overlaps(spec, canvas)).toBe(0);
        });
      }
    }
  });
});
