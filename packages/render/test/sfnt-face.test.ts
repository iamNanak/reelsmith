import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readSfntFace } from '../src/domain/sfnt-face.js';

const font = (path: string) =>
  new Uint8Array(readFileSync(new URL(`../assets/fonts/${path}`, import.meta.url)));

describe('readSfntFace', () => {
  it('reads the family and OS/2 weight of a static face', () => {
    expect(readSfntFace(font('NotoSans-Bold.ttf'))).toEqual({
      family: 'Noto Sans',
      weight: 700,
      variable: false,
    });
  });

  it('prefers the typographic family over a weight-suffixed legacy name', () => {
    // Name ID 1 is "Inter ExtraBold"; name ID 16 is "Inter".
    expect(readSfntFace(font('library/inter/Inter-ExtraBold.ttf'))).toEqual({
      family: 'Inter',
      weight: 800,
      variable: false,
    });
  });

  it('flags a variable font', () => {
    expect(readSfntFace(font('NotoEmoji-Variable.ttf'))?.variable).toBe(true);
  });

  it('returns undefined for bytes that are not a font', () => {
    expect(readSfntFace(new TextEncoder().encode('not a font at all'))).toBeUndefined();
    expect(readSfntFace(new Uint8Array(0))).toBeUndefined();
  });
});
