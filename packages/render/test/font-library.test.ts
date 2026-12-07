import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkManifest } from '@reelsmith/platform';
import type { CanvasKit } from 'canvaskit-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCanvasKit } from '../src/adapters/canvaskit-runtime.adapter.js';
import { createFontLibrary, loadFontAssetManifest } from '../src/create-font-library.js';
import { parseFontLibraryIndex } from '../src/domain/font-library-index.js';
import { checkFace, checkLicence } from './fixtures/font-checks.js';
import { STYLES_DIR } from './render-harness.js';

/**
 * The font library as shipped: the bundled (core) families are in the package, match their
 * checksums and SOURCES.md, are static faces of the weight the index says and load in
 * CanvasKit. Every other family is listed with a pinned source and downloads on demand; the
 * full check of those runs in test/integration/font-download.int.test.ts (opt-in, network).
 */
const FONTS = fileURLToPath(new URL('../assets/fonts/', import.meta.url));
const LIBRARY = join(FONTS, 'library');
const parsed = parseFontLibraryIndex(
  JSON.parse(readFileSync(join(LIBRARY, 'index.json'), 'utf8')) as unknown,
);
if (!parsed.ok) throw new Error(parsed.error.message);
const index = parsed.value;
const bundled = index.families.filter((family) => family.bundled);
const sources = readFileSync(join(FONTS, 'SOURCES.md'), 'utf8');
const CORE = ['Anton', 'Bebas Neue', 'Inter', 'Montserrat', 'Poppins'];

let ck: CanvasKit;
beforeAll(async () => {
  ck = await loadCanvasKit();
});

describe('bundled font library', { timeout: 60_000 }, () => {
  it('bundles the core families: Inter for visuals and four caption workhorses', () => {
    expect(bundled.map((family) => family.family)).toEqual(CORE);
  });

  it.each(bundled.map((family) => [family.family, family] as const))(
    '%s: every face is the static file the index names, with its licence',
    (_name, family) => {
      family.faces.forEach((face) => {
        checkFace(ck, { family, face, bytes: readFileSync(join(LIBRARY, face.file)), sources });
      });
      checkLicence(family, readFileSync(join(LIBRARY, family.licenseFile.file), 'utf8'));
    },
  );

  it('ships exactly the bundled files, within its size budget', () => {
    const listed = new Set(
      bundled.flatMap((f) => [...f.faces.map((x) => x.file), f.licenseFile.file]),
    );
    const onDisk = readdirSync(LIBRARY, { recursive: true, encoding: 'utf8' })
      .filter((path) => /\.(ttf|otf|txt)$/.test(path))
      .map((path) => path.split('\\').join('/'));
    expect(new Set(onDisk)).toEqual(listed);
    const bytes = onDisk.reduce((sum, path) => sum + statSync(join(LIBRARY, path)).size, 0);
    expect(bytes).toBeLessThan(3.5 * 1024 * 1024);
  });
});

describe('font library index', () => {
  it('pins a source and checksum for every file, matching SOURCES.md', () => {
    for (const family of index.families) {
      for (const file of [...family.faces, family.licenseFile]) {
        const row = sources.split('\n').find((line) => line.includes(`\`${file.file}\``));
        expect(row, `${file.file} in SOURCES.md`).toContain(`\`${file.sha256}\``);
        expect(row, file.file).toContain(file.url);
      }
    }
  });

  it('covers the families captions and data visuals ask for', () => {
    const families = index.families.map((family) => family.family);
    expect(families).toHaveLength(36);
    expect(families).toEqual(expect.arrayContaining(['Inter', 'Bebas Neue', 'Mukta', 'Baloo 2']));
    expect(index.families.find((f) => f.family === 'Inter')?.faces.map((f) => f.weight)).toEqual([
      400, 600, 700, 800,
    ]);
  });

  it('is the font kind of the asset store: one asset per family, Inter from its zip', async () => {
    const manifest = await loadFontAssetManifest();
    if (!manifest.ok) throw new Error(manifest.error.message);
    expect(checkManifest(manifest.value).ok).toBe(true);
    expect(manifest.value.entries).toHaveLength(36);
    expect(manifest.value.entries.filter((e) => e.bundled).map((e) => e.title)).toEqual(CORE);
    const inter = manifest.value.entries.find((e) => e.id === 'font:inter');
    expect(inter?.files.map((f) => f.archive?.entry)).toEqual([
      'extras/ttf/Inter-Regular.ttf',
      'extras/ttf/Inter-SemiBold.ttf',
      'extras/ttf/Inter-Bold.ttf',
      'extras/ttf/Inter-ExtraBold.ttf',
      'LICENSE.txt',
    ]);
    const mukta = manifest.value.entries.find((e) => e.id === 'font:mukta');
    expect(mukta).toMatchObject({ kind: 'font', licence: 'OFL-1.1', title: 'Mukta' });
  });
});

describe('createFontLibrary', () => {
  const fonts = createFontLibrary({ stylesDir: STYLES_DIR });

  it('lists every family: the bundled ones installed, the others available to download', async () => {
    const families = await fonts.families();
    if (!families.ok) throw new Error(families.error.message);
    expect(families.value).toHaveLength(index.families.length);
    const installed = families.value.filter((f) => f.installed).map((f) => f.family);
    expect(installed).toEqual(CORE);
    expect(families.value.find((f) => f.family === 'Mukta')).toEqual({
      family: 'Mukta',
      weights: [400, 800],
      source: 'library',
      installed: false,
      category: 'sans',
      scripts: ['latin', 'devanagari'],
      assetId: 'font:mukta',
      downloadBytes: expect.any(Number) as number,
    });
  });

  it('resolves to the nearest bundled weight, a did-you-mean, or the install call', async () => {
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
    const mukta = await fonts.resolve({ family: 'Mukta', weight: 800 });
    expect(!mukta.ok && mukta.error).toMatchObject({
      code: 'ASSET_NOT_INSTALLED',
      hint: expect.stringContaining('install_assets {"ids":["font:mukta"]}') as string,
    });
  });
});
