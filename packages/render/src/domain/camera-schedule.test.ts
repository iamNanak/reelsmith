import type { CameraMove } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { billboardExample } from '../../test/fixtures/billboard-example.js';
import { cameraAt, cameraWindows, easeInOut } from './camera-schedule.js';

// The example cuts 2900–3450 and 5150–6650 (source ms), so output = source until 2900.
const { timeline } = billboardExample();

function move(overrides: Partial<CameraMove>): CameraMove {
  return {
    id: 'm1',
    range: { startMs: 1000, endMs: 2000 },
    kind: 'punch-in',
    target: 'face',
    scale: 1.2,
    ...overrides,
  };
}

describe('cameraWindows', () => {
  it('places a move before any cut at the same output time', () => {
    expect(cameraWindows([move({})], timeline)).toEqual([
      { move: move({}), outputStartMs: 1000, outputEndMs: 2000, sourceStartMs: 1000 },
    ]);
  });

  it('splits a move across a cut and shifts the later part', () => {
    const across = move({ range: { startMs: 2500, endMs: 4000 } });
    const windows = cameraWindows([across], timeline);
    expect(windows.map((w) => [w.outputStartMs, w.outputEndMs, w.sourceStartMs])).toEqual([
      [2500, 2900, 2500],
      [2900, 3450, 3450],
    ]);
  });

  it('drops a move that is wholly inside a cut', () => {
    expect(cameraWindows([move({ range: { startMs: 5200, endMs: 6000 } })], timeline)).toEqual([]);
  });
});

describe('cameraAt', () => {
  it('holds a punch-in at its scale for the whole range, and is off outside it', () => {
    const windows = cameraWindows([move({})], timeline);
    expect(cameraAt(windows, 999)).toBeUndefined();
    expect(cameraAt(windows, 1000)?.scale).toBe(1.2);
    expect(cameraAt(windows, 1999)?.scale).toBe(1.2);
    expect(cameraAt(windows, 2000)).toBeUndefined();
  });

  it('eases a zoom from 1 to its scale on source time', () => {
    const windows = cameraWindows([move({ kind: 'zoom', scale: 1.5 })], timeline);
    expect(cameraAt(windows, 1000)?.scale).toBe(1);
    expect(cameraAt(windows, 1500)?.scale).toBeCloseTo(1.25, 6);
    expect(cameraAt(windows, 1900)?.scale).toBeGreaterThan(1.45);
  });

  it('keeps easing on source time over a cut', () => {
    const zoom = move({ kind: 'zoom', range: { startMs: 2500, endMs: 4500 }, scale: 2 });
    const state = cameraAt(cameraWindows([zoom], timeline), 2900);
    expect(state?.sourceMs).toBe(3450);
    expect(state?.scale).toBeCloseTo(1 + easeInOut(950 / 2000), 6);
  });
});
