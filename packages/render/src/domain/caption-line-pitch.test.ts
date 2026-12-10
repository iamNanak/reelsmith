import { describe, expect, it } from 'vitest';
import type { CaptionLayout } from './caption-layout.js';
import { linePitchPx } from './caption-line-pitch.js';

function layout(lineInk?: CaptionLayout['lineInk']): CaptionLayout {
  const metrics = { ascent: 100, capHeight: 70, descent: 20 };
  return { fontPx: 100, metrics, lines: [], issues: [], ...(lineInk ? { lineInk } : {}) };
}

describe('linePitchPx', () => {
  it('is the look line height when no ink is measured', () => {
    expect(linePitchPx(layout(), 1.15)).toBe(115);
  });

  it('keeps the line height when the ink fits', () => {
    const ink = [
      { above: 80, below: 20 },
      { above: 85, below: 10 },
    ];
    expect(linePitchPx(layout(ink), 1.15)).toBe(115);
  });

  it('grows so a line of matras clears the descenders above it, with a small gap', () => {
    const ink = [
      { above: 80, below: 35 },
      { above: 95, below: 30 },
    ];
    expect(linePitchPx(layout(ink), 1.15)).toBe(136);
  });
});
