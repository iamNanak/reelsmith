import { describe, expect, it } from 'vitest';
import { estimateTextWidth, fitText } from './text-fit.js';

describe('fitText', () => {
  it('keeps the preferred size when the text fits', () => {
    expect(fitText({ text: 'Agency', maxWidth: 800, preferredPx: 100, minPx: 77 })).toEqual({
      lines: ['Agency'],
      sizePx: 100,
      fits: true,
    });
  });

  it('shrinks toward the minimum, landing exactly on it if needed', () => {
    const width = estimateTextWidth('Freelancers', 77);
    const fitted = fitText({ text: 'Freelancers', maxWidth: width, preferredPx: 100, minPx: 77 });
    expect(fitted).toMatchObject({ sizePx: 77, fits: true });
  });

  it('wraps onto more lines when allowed', () => {
    const fitted = fitText({
      text: 'of viewers leave in 3 seconds',
      maxWidth: 500,
      preferredPx: 77,
      minPx: 77,
      maxLines: 3,
    });
    expect(fitted.fits).toBe(true);
    expect(fitted.lines.length).toBeGreaterThan(1);
  });

  it('never goes below the minimum: it cuts the text short and says it does not fit', () => {
    const fitted = fitText({
      text: 'An extremely long label for a bar',
      maxWidth: 300,
      preferredPx: 77,
      minPx: 77,
    });
    expect(fitted.sizePx).toBe(77);
    expect(fitted.fits).toBe(false);
    expect(fitted.lines).toHaveLength(1);
    expect(fitted.lines[0]?.endsWith('…')).toBe(true);
  });

  it('raises a preferred size below the minimum up to it', () => {
    expect(fitText({ text: 'x', maxWidth: 500, preferredPx: 20, minPx: 43 }).sizePx).toBe(43);
  });
});
