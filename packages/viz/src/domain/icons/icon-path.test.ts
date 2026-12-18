import { describe, expect, it } from 'vitest';
import { iconItems, nodePath } from './icon-path.js';
import { placePath } from './svg-path.js';
import { iconNames, iconNode } from './lucide-icons.js';

/** Every x,y endpoint pair in absolute path data written by placePath (no arcs). */
function coordinates(d: string): number[][] {
  const pairs: number[][] = [];
  for (const segment of d.match(/[A-Za-z][^A-Za-z]*/g) ?? []) {
    const nums = segment.slice(1).trim().split(/\s+/).filter(Boolean).map(Number);
    const step = segment[0] === 'A' ? 7 : 2;
    for (let i = 0; i + 1 < nums.length; i += step) {
      const at = step === 7 ? i + 5 : i;
      pairs.push([nums[at] ?? 0, nums[at + 1] ?? 0]);
    }
  }
  return pairs;
}

describe('placePath', () => {
  it('writes relative commands absolute, scaled and moved', () => {
    expect(placePath('M1 2l3 4h5v6z', { s: 2, dx: 10, dy: 20 })).toBe('M12 24L18 32H28V44Z');
  });

  it('scales arc radii and end point but keeps rotation and flags', () => {
    expect(placePath('M0 0a2 2 0 0 1 4 0', { s: 3, dx: 0, dy: 0 })).toBe('M0 0A6 6 0 0 1 12 0');
  });

  it('reads numbers with a leading dot or a minus as separator', () => {
    expect(placePath('M.5-.09', { s: 1, dx: 0, dy: 0 })).toBe('M0.5 -0.09');
  });

  it('reads arc flags written without spaces and exponent numbers', () => {
    expect(placePath('M0 0a1 1 0 011 1', { s: 1, dx: 0, dy: 0 })).toBe('M0 0A1 1 0 0 1 1 1');
    expect(placePath('M1e-3 2E1', { s: 1, dx: 0, dy: 0 })).toBe('M0 20');
  });

  it('treats extra pairs after a move as lines, and repeats curves', () => {
    expect(placePath('m1 1 2 2 3 3', { s: 1, dx: 0, dy: 0 })).toBe('M1 1L3 3L6 6');
    expect(placePath('M0 0c1 1 2 2 3 3 1 1 2 2 3 3', { s: 1, dx: 0, dy: 0 })).toBe(
      'M0 0C1 1 2 2 3 3C4 4 5 5 6 6',
    );
  });

  it('handles smooth and quadratic commands, relative and absolute', () => {
    expect(placePath('M0 0s1 1 2 2q1 0 1 1t1 1T5 5S6 6 7 7Q8 8 9 9', { s: 1, dx: 0, dy: 0 })).toBe(
      'M0 0S1 1 2 2Q3 2 3 3T4 4T5 5S6 6 7 7Q8 8 9 9',
    );
  });

  it('starts a relative move after Z at the subpath start', () => {
    expect(placePath('M2 2h2zm1 1', { s: 1, dx: 0, dy: 0 })).toBe('M2 2H4ZM3 3');
  });

  it('rounds to two decimals', () => {
    expect(placePath('M0.3333 0.6666', { s: 1, dx: 0, dy: 0 })).toBe('M0.33 0.67');
  });
});

describe('nodePath', () => {
  it('draws a circle as two arcs', () => {
    const d = nodePath('circle', { cx: '12', cy: '12', r: '10' });
    expect(d.startsWith('M2 12A10 10')).toBe(true);
    expect(d).toBe('M2 12A10 10 0 1 0 22 12A10 10 0 1 0 2 12Z');
  });

  it('draws an ellipse as two arcs', () => {
    expect(nodePath('ellipse', { cx: '12', cy: '5', rx: '9', ry: '3' })).toBe(
      'M3 5A9 3 0 1 0 21 5A9 3 0 1 0 3 5Z',
    );
  });

  it('draws a plain rect and a rounded one', () => {
    expect(nodePath('rect', { x: '2', y: '4', width: '20', height: '16' })).toBe('M2 4H22V20H2Z');
    expect(nodePath('rect', { x: '2', y: '4', width: '20', height: '16', rx: '2' })).toBe(
      'M4 4H20A2 2 0 0 1 22 6V18A2 2 0 0 1 20 20H4A2 2 0 0 1 2 18V6A2 2 0 0 1 4 4Z',
    );
  });

  it('uses ry when given and caps radii at half the size', () => {
    expect(nodePath('rect', { x: '0', y: '0', width: '4', height: '2', rx: '9', ry: '9' })).toBe(
      'M2 0H2A2 1 0 0 1 4 1V1A2 1 0 0 1 2 2H2A2 1 0 0 1 0 1V1A2 1 0 0 1 2 0Z',
    );
  });

  it('draws lines, polylines and paths', () => {
    expect(nodePath('line', { x1: '1', y1: '2', x2: '3', y2: '4' })).toBe('M1 2L3 4');
    expect(nodePath('polyline', { points: '1 2 3 4 5,6' })).toBe('M1 2L3 4L5 6');
    expect(nodePath('path', { d: 'm1 1h2' })).toBe('m1 1h2');
  });

  it('returns empty data for an unknown element', () => {
    expect(nodePath('text', {})).toBe('');
  });
});

describe('iconItems', () => {
  const box = { x: 100, y: 200, width: 48, height: 96 };

  it('fits the icon in the box, centred, with a scaled stroke', () => {
    const items = iconItems('rocket', { box, color: 'text' });
    expect(items).toHaveLength(4);
    for (const item of items) {
      expect(item.kind).toBe('path');
      expect(item.stroke).toEqual({ color: 'text', widthPx: 4, cap: 'round', join: 'round' });
      expect(item.fill).toBeUndefined();
      for (const [x, y] of coordinates(item.d)) {
        expect(x).toBeGreaterThanOrEqual(100);
        expect(x).toBeLessThanOrEqual(148);
        expect(y).toBeGreaterThanOrEqual(224);
        expect(y).toBeLessThanOrEqual(272);
      }
    }
  });

  it('passes opacity through when given', () => {
    const items = iconItems('rocket', { box, color: 'accent', opacity: 0.5 });
    expect(items.every((item) => item.opacity === 0.5)).toBe(true);
    expect(iconItems('rocket', { box, color: 'accent' })[0]).not.toHaveProperty('opacity');
  });

  it('fills only the elements Lucide fills', () => {
    const items = iconItems('tags', { box, color: 'accent' });
    const filled = items.filter((item) => item.fill !== undefined);
    expect(filled).toHaveLength(1);
    expect(filled[0]?.fill).toBe('accent');
  });

  it('draws every Lucide icon: one item per element, finite numbers only', () => {
    for (const name of iconNames()) {
      const items = iconItems(name, { box, color: 'text' });
      expect(items.length, name).toBe(iconNode(name)?.length);
      for (const item of items) expect(item.d, name).not.toMatch(/NaN|Infinity/);
    }
  });

  it('returns nothing for an unknown icon', () => {
    expect(iconItems('nope', { box, color: 'text' })).toEqual([]);
  });

  it('gives equal results on repeated calls (cached element paths)', () => {
    const a = iconItems('rocket', { box, color: 'text' });
    expect(iconItems('rocket', { box, color: 'text' })).toEqual(a);
    expect(a.length).toBeGreaterThan(0);
  });
});
