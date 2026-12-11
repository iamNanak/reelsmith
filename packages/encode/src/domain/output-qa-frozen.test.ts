import { describe, expect, it } from 'vitest';
import { frozenStretches } from './output-qa-frozen.js';

/* 25 fps: one difference per 40 ms frame. */
const at = (values: readonly number[]) => values.map((diff, i) => ({ ms: i * 40, diff }));
const repeat = (value: number, frames: number): number[] => Array<number>(frames).fill(value);

describe('frozenStretches', () => {
  it('a moving picture never freezes, a still talking head included', () => {
    expect(frozenStretches(at(repeat(0.1, 250)))).toEqual([]);
  });

  it('a held frame for 2 s is one frozen stretch covering it', () => {
    const diffs = at([...repeat(0.2, 50), ...repeat(0.01, 50), ...repeat(0.2, 50)]);
    expect(frozenStretches(diffs)).toEqual([{ startMs: 2000, endMs: 4000 }]);
  });

  it('captions changing over a held frame still count as frozen', () => {
    const held = Array.from({ length: 50 }, (_, i) => (i % 8 === 0 ? 2 : 0.012));
    const diffs = at([...repeat(0.2, 50), ...held, ...repeat(0.2, 50)]);
    expect(frozenStretches(diffs)).toHaveLength(1);
  });

  it('a held stretch shorter than a second is not frozen', () => {
    const diffs = at([...repeat(0.2, 50), ...repeat(0.01, 20), ...repeat(0.2, 50)]);
    expect(frozenStretches(diffs)).toEqual([]);
  });

  it('a hold at the very end still counts when a full second is left', () => {
    expect(frozenStretches(at([...repeat(0.2, 50), ...repeat(0.0, 30)]))).toHaveLength(1);
    expect(frozenStretches(at([...repeat(0.2, 50), ...repeat(0.0, 15)]))).toEqual([]);
  });
});
