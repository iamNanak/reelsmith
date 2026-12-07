import { createHash } from 'node:crypto';
import type { CanvasKit } from 'canvaskit-wasm';
import { expect } from 'vitest';
import { toArrayBuffer } from '../../src/adapters/canvaskit-runtime.adapter.js';
import type { LibraryFace, LibraryFamily } from '../../src/domain/font-library-index.js';
import { readSfntFace } from '../../src/domain/sfnt-face.js';

/** What every library face must be, bundled or downloaded: shared by the unit and int tests. */
const LATIN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,!?-';
const DEVANAGARI = 'नमस्ते दोस्तों क्या हाल है';
const LICENCE = { 'OFL-1.1': 'SIL OPEN FONT LICENSE Version 1.1', 'Apache-2.0': 'Apache License' };

function missing(ck: CanvasKit, bytes: Uint8Array, text: string): string[] {
  const face = ck.Typeface.MakeTypefaceFromData(toArrayBuffer(bytes));
  if (face === null) return ['<no typeface>'];
  const chars = Array.from(text.replace(/\s/g, ''));
  const ids = face.getGlyphIDs(chars.join(''));
  face.delete();
  return chars.filter((_, i) => ids[i] === 0);
}

export interface FaceCheck {
  readonly family: LibraryFamily;
  readonly face: LibraryFace;
  readonly bytes: Uint8Array;
  /** SOURCES.md, which must list the file with the same sha256. */
  readonly sources: string;
}

/** Checksum, SOURCES.md row, static OS/2 weight, CanvasKit family name and glyph coverage. */
export function checkFace(ck: CanvasKit, { family, face, bytes, sources }: FaceCheck): void {
  expect(createHash('sha256').update(bytes).digest('hex'), face.file).toBe(face.sha256);
  expect(bytes.byteLength, face.file).toBe(face.size);
  const row = sources.split('\n').find((line) => line.includes(`\`${face.file}\``));
  expect(row, `${face.file} in SOURCES.md`).toContain(`\`${face.sha256}\``);
  expect(readSfntFace(bytes), face.file).toEqual({
    family: family.family,
    weight: face.weight,
    variable: false,
  });
  const typeface = ck.Typeface.MakeTypefaceFromData(toArrayBuffer(bytes));
  expect(typeface?.getFamilyName(), face.file).toBe(family.family);
  typeface?.delete();
  expect(missing(ck, bytes, LATIN), `${face.file} Latin`).toEqual([]);
  if (family.scripts.includes('devanagari')) {
    expect(missing(ck, bytes, DEVANAGARI), `${face.file} Devanagari`).toEqual([]);
  }
}

export function checkLicence(family: LibraryFamily, text: string): void {
  expect(text, family.licenseFile.file).toContain(LICENCE[family.license]);
}
