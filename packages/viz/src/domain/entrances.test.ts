import { describe, expect, it } from 'vitest';
import type { DisplayItem, DisplayPath, DisplayText } from './display-list.js';
import { applyEntrance, ENTRANCE_NAMES, entranceMs } from './entrances.js';
import type { EntranceName } from './entrances.js';
import { itemBox } from './item-box.js';

const box = { x: 100, y: 200, width: 800, height: 1000 };
const rect: DisplayItem = { kind: 'rect', x: 100, y: 200, width: 50, height: 50, fill: 'accent' };
const path: DisplayPath = { kind: 'path', d: 'M0 0L10 10', stroke: { color: 'text', widthPx: 4 } };
const text: DisplayText = {
  kind: 'text',
  text: '₹72,71,947 🍕',
  x: 0,
  y: 0,
  font: { family: 'Inter', weight: 700, sizePx: 40 },
  align: 'left',
  color: 'text',
};
const items: DisplayItem[] = [rect, path, text];

function run(name: EntranceName, p: number, list: readonly DisplayItem[] = items): DisplayItem[] {
  const ms = entranceMs(name, 10_000);
  return applyEntrance({ items: list, name, localMs: p * ms, durationMs: 10_000, box });
}

describe('entranceMs', () => {
  it('follows the rules', () => {
    expect(entranceMs('pop', 600)).toBe(240);
    expect(entranceMs('bounce', 10_000)).toBe(500);
    expect(entranceMs('fade', 200)).toBe(120);
    expect(entranceMs('fade', 10_000)).toBe(300);
    expect(entranceMs('rise', 10_000)).toBe(400);
  });
});

describe('applyEntrance', () => {
  it.each(ENTRANCE_NAMES)('%s returns the items unchanged once finished', (name) => {
    expect(run(name, 1)).toEqual(items);
  });

  it('never mutates its input', () => {
    const copy = structuredClone(items);
    for (const name of ENTRANCE_NAMES) run(name, 0.4);
    expect(items).toEqual(copy);
  });

  it('pop peaks above 1 but never over 1.12', () => {
    let peak = 0;
    for (let i = 0; i <= 50; i += 1) {
      peak = Math.max(peak, run('pop', i / 50, [rect])[0]?.transform?.scale ?? 0);
    }
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(1.12);
  });

  it.each(['fade', 'rise', 'slide-up', 'slide-left'] as const)('%s never scales past 1', (name) => {
    for (let i = 0; i <= 50; i += 1) {
      expect(run(name, i / 50, [rect])[0]?.transform?.scale ?? 1).toBeLessThanOrEqual(1);
    }
  });

  it('bounce settles and never rises more than 0.5 px past rest', () => {
    for (let i = 0; i <= 100; i += 1) {
      const dy = run('bounce', i / 100, [rect])[0]?.transform?.dy ?? 0;
      expect(dy).toBeLessThanOrEqual(0.5);
    }
    const end = run('bounce', 1, [rect])[0];
    expect(end?.transform?.dy ?? 0).toBe(0);
    expect(end?.opacity ?? 1).toBe(1);
  });

  it('type never leaves a lone surrogate', () => {
    const emoji: DisplayText = { ...text, text: 'Pizza 🍕🍕 night' };
    for (let i = 0; i <= 100; i += 1) {
      const shown = (run('type', i / 100, [emoji])[0] as DisplayText).text;
      expect(shown).not.toMatch(
        /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/,
      );
    }
    expect((run('type', 0, [emoji])[0] as DisplayText).text).toBe('');
  });

  it('type never types a number: text with digits only fades', () => {
    const [shown] = run('type', 0.5, [text]);
    expect((shown as DisplayText).text).toBe(text.text);
    expect(shown?.opacity).toBeLessThan(1);
  });

  it.each(['center', 'right'] as const)('typed %s text keeps its start edge fixed', (align) => {
    const words: DisplayText = { ...text, text: 'Hello there world', x: 500, align };
    const left = itemBox(words)?.x ?? 0;
    for (let i = 1; i <= 20; i += 1) {
      const shown = run('type', i / 20, [words])[0] as DisplayText;
      expect(Math.abs((itemBox(shown)?.x ?? 0) - left)).toBeLessThanOrEqual(1);
    }
  });

  it('type never shows part of a grapheme cluster', () => {
    const hindi: DisplayText = { ...text, text: 'नमस्ते दुनिया' };
    const clusters = [
      ...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(hindi.text),
    ];
    const prefixes = new Set(
      clusters.map((_, n) =>
        clusters
          .slice(0, n + 1)
          .map((c) => c.segment)
          .join(''),
      ),
    );
    prefixes.add('');
    for (let i = 0; i <= 100; i += 1) {
      expect(prefixes.has((run('type', i / 100, [hindi])[0] as DisplayText).text)).toBe(true);
    }
  });

  it('draw-on trims paths and fades the rest; keeps an existing trim start', () => {
    const [r, a] = run('draw-on', 0.5, [rect, path]);
    expect(r?.opacity).toBeLessThan(1);
    expect((a as DisplayPath).trim).toEqual({ start: 0, end: 0.5 });
    const trimmed = { ...path, trim: { start: 0.2, end: 0.6 } };
    const [b] = run('draw-on', 0.5, [trimmed]);
    expect((b as DisplayPath).trim?.start).toBe(0.2);
    expect((b as DisplayPath).trim?.end).toBeCloseTo(0.4);
  });

  it('count-up only fades', () => {
    const [r] = run('count-up', 0.5, [rect]);
    expect(r?.transform).toBeUndefined();
    expect(r?.opacity).toBeLessThan(1);
  });

  it('composes with an existing transform instead of replacing it', () => {
    const own = { ...rect, transform: { scale: 2, originX: 0, originY: 0, dx: 10, dy: 5 } };
    const half = applyEntrance({
      items: [own],
      name: 'slide-up',
      localMs: 0,
      durationMs: 10_000,
      box,
    });
    expect(half[0]?.transform).toMatchObject({ scale: 2, dx: 10, dy: 5 + 0.25 * box.height });
  });

  it('composes exactly: old transform first, then the entrance', () => {
    type T = { scale: number; originX: number; originY: number; dx?: number; dy?: number };
    const draw = (t: T, x: number, y: number): [number, number] => [
      (t.dx ?? 0) + t.originX + t.scale * (x - t.originX),
      (t.dy ?? 0) + t.originY + t.scale * (y - t.originY),
    ];
    const old: T = { scale: 1.5, originX: 30, originY: 70, dx: 12, dy: -8 };
    const own = { ...rect, transform: old };
    for (const p of [0.1, 0.4, 0.7]) {
      const composed = run('pop', p, [own])[0]?.transform as T;
      const step = run('pop', p, [rect])[0]?.transform as T;
      for (const [x, y] of [
        [0, 0],
        [100, 40],
        [-20, 300],
      ] as const) {
        const [mx, my] = draw(old, x, y);
        const [ex, ey] = draw(step, mx, my);
        const [cx, cy] = draw(composed, x, y);
        expect(cx).toBeCloseTo(ex, 6);
        expect(cy).toBeCloseTo(ey, 6);
      }
    }
    const near = run('pop', 0.9999, [own])[0]?.transform as T;
    expect(near.scale).toBeCloseTo(1.5, 3);
    expect(near.dx).toBeCloseTo(12, 1);
    expect(near.dy).toBeCloseTo(-8, 1);
  });

  it('a 300 ms pop is near settled just before its entrance ends, and ends before 300 ms', () => {
    expect(entranceMs('pop', 300)).toBeLessThan(300);
    const [r] = applyEntrance({ items: [rect], name: 'pop', localMs: 119, durationMs: 300, box });
    expect(Math.abs((r?.transform?.scale ?? 1) - 1)).toBeLessThan(0.01);
    expect(r?.opacity ?? 1).toBe(1);
  });
});
