import { describe, expect, it } from 'vitest';
import type { DisplayItem, DisplayPath, DisplayText } from './display-list.js';
import { applyEntrance, ENTRANCE_NAMES, entranceMs } from './entrances.js';
import type { EntranceName } from './entrances.js';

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
    for (let i = 0; i <= 100; i += 1) {
      const shown = (run('type', i / 100, [text])[0] as DisplayText).text;
      expect(shown).not.toMatch(
        /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/,
      );
    }
    expect((run('type', 0, [text])[0] as DisplayText).text).toBe('');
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
    const popped = run('pop', 0.5, [own])[0]?.transform;
    expect(popped?.scale).toBeGreaterThan(1.5);
  });

  it('a 300 ms pop is within 1% of settled at 299 ms', () => {
    const [r] = applyEntrance({
      items: [rect],
      name: 'pop',
      localMs: 299,
      durationMs: 300,
      box,
    });
    expect(Math.abs((r?.transform?.scale ?? 1) - 1)).toBeLessThan(0.01);
    expect(r?.opacity ?? 1).toBe(1);
  });
});
