import { describe, expect, it } from 'vitest';
import type { DisplayRect } from './display-list.js';
import { itemBox, transformBox } from './item-box.js';

const base: DisplayRect = { kind: 'rect', x: 100, y: 100, width: 100, height: 50, fill: 'accent' };

describe('itemBox transform', () => {
  it('scales a rect about its origin', () => {
    const rect = { ...base, transform: { scale: 2, originX: 150, originY: 125 } };
    expect(itemBox(rect)).toEqual({ x: 50, y: 75, width: 200, height: 100 });
  });

  it('moves by dx/dy', () => {
    const rect: DisplayRect = {
      kind: 'rect',
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      fill: 'accent',
      transform: { scale: 1, originX: 0, originY: 0, dx: 5, dy: -3 },
    };
    expect(itemBox(rect)).toEqual({ x: 5, y: -3, width: 10, height: 10 });
  });

  it('is unchanged without a transform', () => {
    expect(itemBox(base)).toEqual({ x: 100, y: 100, width: 100, height: 50 });
  });

  it('gives a zero-size box at the origin for scale <= 0', () => {
    const box = transformBox(base, { scale: 0, originX: 150, originY: 125 });
    expect(box).toEqual({ x: 150, y: 125, width: 0, height: 0 });
    expect(transformBox(base, { scale: -1, originX: 150, originY: 125 }).width).toBe(0);
  });

  it('boxes a transformed text item', () => {
    const text = itemBox({
      kind: 'text',
      text: 'Hi',
      x: 10,
      y: 20,
      font: { family: 'x', weight: 400, sizePx: 20 },
      align: 'left',
      color: 'text',
      transform: { scale: 1, originX: 0, originY: 0, dx: 1, dy: 2 },
    });
    expect(text?.x).toBe(11);
    expect(text?.y).toBe(22);
  });
});
