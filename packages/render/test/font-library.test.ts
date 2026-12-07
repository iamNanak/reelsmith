import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CanvasKit } from 'canvaskit-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCanvasKit, toArrayBuffer } from '../src/adapters/canvaskit-runtime.adapter.js';
import { createFontLibrary } from '../src/create-font-library.js';
import { parseFontLibraryIndex, type LibraryFamily } from '../src/domain/font-library-index.js';
import { readSfntFace } from '../src/domain/sfnt-face.js';
import { STYLES_DIR } from './render-harness.js';

/**
 * The bundled font library as shipped: every file in index.json is there, matches its checksum
 * and SOURCES.md, is a static face of the weight the index says, loads in CanvasKit under its
 * family name and covers basic Latin (and Devanagari where the index says so).
 */
const FONTS = fileURLToPath(new URL('../assets/fonts/', import.meta.url));
const LIBRARY = join(FONTS, 'library');
const parsed = parseFontLibraryIndex(
  JSON.parse(readFileSync(join(LIBRARY, 'index.json'), 'utf8')) as unknown,
);
if (!parsed.ok) throw new Error(parsed.error.message);
const index = parsed.value;
const sources = readFileSync(join(FONTS, 'SOURCES.md'), 'utf8');

const LATIN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,!?-';
const DEVANAGARI = 'नमस्ते दोस्तों क्या हाल है';
const LICENCE = { 'OFL-1.1': 'SIL OPEN FONT LICENSE Version 1.1', 'Apache-2.0': 'Apache License' };

let ck: CanvasKit;
beforeAll(async () => {
  ck = await loadCanvasKit();
});

function missing(bytes: Uint8Array, text: string): string[] {
  const face = ck.Typeface.MakeTypefaceFromData(toArrayBuffer(bytes));
  if (face === null) return ['<no typeface>'];
  const chars = Array.from(text.replace(/\s/g, ''));
  const ids = face.getGlyphIDs(chars.join(''));
  face.delete();
  return chars.filter((_, i) => ids[i] === 0);
}

function checkFace(family: LibraryFamily, face: LibraryFamily['faces'][number]): void {
  const bytes = new Uint8Array(readFileSync(join(LIBRARY, face.file)));
  expect(createHash('sha256').update(bytes).digest('hex'), face.file).toBe(face.sha256);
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
  expect(missing(bytes, LATIN), `${face.file} Latin`).toEqual([]);
  if (family.scripts.includes('devanagari')) {
    expect(missing(bytes, DEVANAGARI), `${face.file} Devanagari`).toEqual([]);
  }
}

describe('font library', { timeout: 60_000 }, () => {
  it.each(index.families.map((family) => [family.family, family] as const))(
    '%s: every face is the static file the index names',
    (_name, family) => {
      family.faces.forEach((face) => {
        checkFace(family, face);
      });
    },
  );

  it.each(index.families.map((family) => [family.family, family] as const))(
    '%s: keeps its licence file next to its fonts',
    (_name, family) => {
      const folder = join(LIBRARY, family.faces[0]?.file.split('/')[0] ?? '');
      const licence = readdirSync(folder).find((name) => /^(OFL|LICENSE)\.txt$/.test(name));
      expect(licence, folder).toBeDefined();
      const text = readFileSync(join(folder, licence ?? ''), 'utf8');
      expect(text).toContain(LICENCE[family.license]);
    },
  );

  it('lists every font file on disk, and stays within its size budget', () => {
    const listed = new Set(index.families.flatMap((f) => f.faces.map((face) => face.file)));
    const onDisk = readdirSync(LIBRARY, { recursive: true, encoding: 'utf8' })
      .filter((path) => /\.(ttf|otf)$/.test(path))
      .map((path) => path.split('\\').join('/'));
    expect(new Set(onDisk)).toEqual(listed);
    const bytes = onDisk.reduce((sum, path) => sum + statSync(join(LIBRARY, path)).size, 0);
    expect(bytes).toBeLessThan(14 * 1024 * 1024);
  });

  it('covers the families captions and data visuals ask for', () => {
    const families = index.families.map((family) => family.family);
    expect(families).toEqual(expect.arrayContaining(['Inter', 'Bebas Neue', 'Mukta', 'Baloo 2']));
    expect(index.families.find((f) => f.family === 'Inter')?.faces.map((f) => f.weight)).toEqual([
      400, 600, 700, 800,
    ]);
  });
});

describe('createFontLibrary', () => {
  const fonts = createFontLibrary({ stylesDir: STYLES_DIR });

  it('lists every library family with its weights', async () => {
    const families = await fonts.families();
    if (!families.ok) throw new Error(families.error.message);
    expect(families.value).toHaveLength(index.families.length);
    expect(families.value.find((f) => f.family === 'Mukta')).toEqual({
      family: 'Mukta',
      weights: [400, 800],
      source: 'library',
      category: 'sans',
      scripts: ['latin', 'devanagari'],
    });
  });

  it('resolves a request to the nearest bundled weight, or a did-you-mean', async () => {
    const inter = await fonts.resolve({ family: 'inter', weight: 900 });
    expect(inter.ok && inter.value).toEqual({
      family: 'Inter',
      weight: 800,
      requestedWeight: 900,
      source: 'library',
    });
    const typo = await fonts.resolve({ family: 'Bebas Nue', weight: 400 });
    expect(!typo.ok && typo.error).toMatchObject({
      code: 'FONT_UNKNOWN',
      hint: 'Did you mean `Bebas Neue`?',
    });
  });
});
