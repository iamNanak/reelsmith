import { describe, expect, it } from 'vitest';
import { coverFor, type Frame } from './camera.js';
import { coverAt, quoteAims } from './shot.js';
import type { Sweep } from './sweep.js';

const frame: Frame = {
  card: { x: 0, y: 200, width: 1080, height: 1360 },
  image: { width: 1290, height: 12_000 },
};
const quotes = [
  { text: 'first', boxes: [{ x: 0.1, y: 0.3, width: 0.5, height: 0.004 }] },
  { text: 'second', boxes: [{ x: 0.2, y: 0.7, width: 0.3, height: 0.004 }] },
];
const sweeps: Sweep[] = [
  { startMs: 1200, ms: 800, widths: [0.5] },
  { startMs: 2400, ms: 600, widths: [0.3] },
];
const aims = quoteAims(frame, quotes);
const path = { aims, sweeps };
const zoomAt = (ms: number) => coverAt(frame, path, ms).zoom;

describe('source-card camera over time', () => {
  it('opens at 0.85 × fit, or 1 when that is higher', () => {
    const fit = aims[0]?.zoom ?? 0;
    expect(fit).toBeGreaterThan(1 / 0.85);
    expect(zoomAt(0)).toBeCloseTo(Math.max(1, 0.85 * fit), 9);
  });

  it('never zooms out during the push and lands on fit at the first sweep', () => {
    let last = zoomAt(0);
    for (let ms = 0; ms <= 1200; ms += 20) {
      expect(zoomAt(ms)).toBeGreaterThanOrEqual(last - 1e-12);
      last = zoomAt(ms);
    }
    expect(zoomAt(1200)).toBeCloseTo(aims[0]?.zoom ?? 0, 9);
  });

  it('reaches the second quote by its sweep start + 500 ms', () => {
    const to = aims[1];
    if (to === undefined) throw new Error('no aim');
    expect(coverAt(frame, path, 2400 + 500)).toEqual(coverFor(frame, to.focus, to.zoom));
    expect(coverAt(frame, path, 2400 + 250)).not.toEqual(coverFor(frame, to.focus, to.zoom));
  });
});
