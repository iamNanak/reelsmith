import { describe, expect, it } from 'vitest';
import { splitBand, type SplitWindow } from './split-band.js';

const frame = { width: 1080, height: 1920 };
const at = { frame, source: frame };
const win: SplitWindow = { range: { startMs: 0, endMs: 1000 }, row: 960, aim: { x: 0.5, y: 0.5 } };

describe('splitBand', () => {
  it('absent speakerHalf keeps the bottom band numbers', () => {
    expect(splitBand(win, at)).toEqual({ srcY: 720, destY: 960, height: 960 });
  });

  it('speakerHalf bottom is the same as absent', () => {
    expect(splitBand({ ...win, speakerHalf: 'bottom' }, at)).toEqual(splitBand(win, at));
  });

  it('speakerHalf top copies into rows 0..row, aimed the same way', () => {
    expect(splitBand({ ...win, row: 900, speakerHalf: 'top' }, at)).toEqual({
      srcY: 960 - Math.round(900 * 0.25),
      destY: 0,
      height: 900,
    });
  });

  it('speakerHalf middle copies the sandwich band, the face 40% down it', () => {
    const band = { ...win, row: 634, endRow: 1286, speakerHalf: 'middle' as const };
    expect(splitBand(band, at)).toEqual({
      srcY: 960 - Math.round(652 * 0.4),
      destY: 634,
      height: 652,
    });
  });

  it('a middle band never reads past the frame', () => {
    const band = { ...win, row: 634, endRow: 1286, speakerHalf: 'middle' as const };
    expect(splitBand({ ...band, aim: { x: 0.5, y: 0.99 } }, at).srcY).toBe(1920 - 652);
  });
});
