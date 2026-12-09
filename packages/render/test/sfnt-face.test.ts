import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readCapHeight, readLineMetrics, readSfntFace } from '../src/domain/sfnt-face.js';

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

describe('readCapHeight', () => {
  it('reads OS/2 sCapHeight as a share of the em', () => {
    expect(readCapHeight(font('NotoSans-Bold.ttf'))).toBeCloseTo(714 / 1000, 6);
    const anton = new URL(
      '../test/fixtures/static-style/presets-fixture/fonts/Anton-Regular.ttf',
      import.meta.url,
    );
    expect(readCapHeight(new Uint8Array(readFileSync(anton)))).toBeCloseTo(1760 / 2048, 6);
  });

  it('returns undefined for bytes that are not a font', () => {
    expect(readCapHeight(new TextEncoder().encode('not a font at all'))).toBeUndefined();
  });
});

describe('readLineMetrics', () => {
  it('reads hhea ascender and |descender| as shares of the em', () => {
    expect(readLineMetrics(font('NotoSans-Bold.ttf'))).toEqual({
      ascentEm: 1.069,
      descentEm: 0.293,
    });
    const anton = readLineMetrics(font('library/anton/Anton-Regular.ttf'));
    expect(anton?.ascentEm).toBeCloseTo(2409 / 2048, 6);
    expect(anton?.descentEm).toBeCloseTo(674 / 2048, 6);
  });

  it('returns undefined for bytes that are not a font', () => {
    expect(readLineMetrics(new TextEncoder().encode('not a font at all'))).toBeUndefined();
  });
});
