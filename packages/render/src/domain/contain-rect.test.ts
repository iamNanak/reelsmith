import { describe, expect, it } from 'vitest';
import { containRect } from './contain-rect.js';

describe('containRect', () => {
  const box = { x: 100, y: 100, width: 40, height: 40 };

  it('centres a wide picture with room above and below', () => {
    expect(containRect({ width: 20, height: 10 }, box)).toEqual({
      x: 100,
      y: 110,
      width: 40,
      height: 20,
    });
  });

  it('centres a tall picture with room left and right', () => {
    expect(containRect({ width: 10, height: 20 }, box)).toEqual({
      x: 110,
      y: 100,
      width: 20,
      height: 40,
    });
  });

  it('scales a small picture up to fill the limiting side', () => {
    expect(containRect({ width: 4, height: 4 }, box)).toEqual(box);
  });

  it('returns the box for an empty picture', () => {
    expect(containRect({ width: 0, height: 0 }, box)).toEqual(box);
  });
});
