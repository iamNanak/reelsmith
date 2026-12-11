import { describe, expect, it } from 'vitest';
import { isBleedPicture } from './bleed.js';

const size = { width: 1080, height: 1920 };

describe('isBleedPicture', () => {
  it('exempts a full-frame picture and a full-frame plain ground', () => {
    const full = { x: 0, y: 0, width: 1080, height: 1920 };
    expect(isBleedPicture({ kind: 'image', ...full } as never, 'full-screen', size)).toBe(true);
    expect(
      isBleedPicture({ kind: 'rect', ...full, fill: '#fff' } as never, 'full-screen', size),
    ).toBe(true);
  });

  it('exempts a picture spanning the full width inside the frame, not a narrower one', () => {
    const wide = { kind: 'image', x: 0, y: 555, width: 1080, height: 810 } as never;
    const narrow = { kind: 'image', x: 40, y: 555, width: 1000, height: 810 } as never;
    expect(isBleedPicture(wide, 'full-screen', size)).toBe(true);
    expect(isBleedPicture(narrow, 'full-screen', size)).toBe(false);
  });

  it('never exempts a band of plain colour narrower than the frame', () => {
    const band = { kind: 'rect', x: 0, y: 555, width: 1080, height: 810, fill: '#fff' } as never;
    expect(isBleedPicture(band, 'full-screen', size)).toBe(false);
  });
});
