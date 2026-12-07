import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNodeAssetStore, type AssetStore } from '@reelsmith/platform';
import { canvasSize } from '@reelsmith/schema';
import type { CanvasKit } from 'canvaskit-wasm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCanvasKitPainter } from '../../src/adapters/canvaskit-painter.adapter.js';
import { loadCanvasKit } from '../../src/adapters/canvaskit-runtime.adapter.js';
import { createFsFontProvider } from '../../src/adapters/fs-font-provider.adapter.js';
import { loadFontFaces } from '../../src/application/font-faces.js';
import { createFontLibrary, loadFontAssetManifest } from '../../src/create-font-library.js';
import { parseFontLibraryIndex } from '../../src/domain/font-library-index.js';
import { defaultTheme } from '../../src/domain/visual-themes.js';
import type { DisplayListPainter } from '../../src/ports/display-list-painter.port.js';
import { checkFace, checkLicence } from '../fixtures/font-checks.js';

/**
 * Opt-in, needs the network: REELSMITH_NETWORK_TESTS=1 pnpm test:integration. Downloads every
 * on-demand family from its pinned upstream URL through the asset store into a temp folder,
 * then runs the same checks as the bundled ones (checksum, SOURCES.md, static weight,
 * CanvasKit family name, glyph coverage, licence) and draws Mukta's own Devanagari.
 */
const NETWORK = process.env.REELSMITH_NETWORK_TESTS === '1';
const FONTS = fileURLToPath(new URL('../../assets/fonts/', import.meta.url));
const sources = readFileSync(join(FONTS, 'SOURCES.md'), 'utf8');
const parsed = parseFontLibraryIndex(
  JSON.parse(readFileSync(join(FONTS, 'library', 'index.json'), 'utf8')) as unknown,
);
if (!parsed.ok) throw new Error(parsed.error.message);
const onDemand = parsed.value.families.filter((family) => !family.bundled);

let root = '';
let store: AssetStore;
let ck: CanvasKit;

beforeAll(async () => {
  if (!NETWORK) return;
  root = await mkdtemp(join(tmpdir(), 'reelsmith-fonts-'));
  const manifest = await loadFontAssetManifest();
  if (!manifest.ok) throw new Error(manifest.error.message);
  store = createNodeAssetStore({ manifests: [manifest.value], root });
  ck = await loadCanvasKit();
}, 300_000);
afterAll(async () => {
  if (root !== '') await rm(root, { recursive: true, force: true });
});

describe.skipIf(!NETWORK)('on-demand font library (downloads)', { timeout: 300_000 }, () => {
  it('installs every on-demand family, verified', async () => {
    const ids = (await store.list('font')).filter((a) => a.state === 'available').map((a) => a.id);
    expect(ids).toHaveLength(onDemand.length);
    const result = await store.ensure(ids);
    if (!result.ok) throw new Error(`${result.error.message} ${result.error.hint ?? ''}`);
    expect(result.value.installed).toHaveLength(onDemand.length);
  });

  it.each(onDemand.map((family) => [family.family, family] as const))(
    '%s: every face is the static file the index names, with its licence',
    (_name, family) => {
      const dir = store.dir('font');
      for (const face of family.faces) {
        checkFace(ck, { family, face, bytes: readFileSync(join(dir, face.file)), sources });
      }
      checkLicence(family, readFileSync(join(dir, family.licenseFile.file), 'utf8'));
    },
  );

  it('then lists and resolves every family as installed', async () => {
    const fonts = createFontLibrary({
      stylesDir: '/nonexistent',
      installedFontsDir: store.dir('font'),
    });
    const families = await fonts.families();
    expect(families.ok && families.value.every((f) => f.installed)).toBe(true);
    const mukta = await fonts.resolve({ family: 'Mukta', weight: 700 });
    expect(mukta.ok && mukta.value.weight).toBe(800);
  });

  it('draws Mukta with its own Devanagari glyphs, not the Noto fallback', async () => {
    const fonts = createFsFontProvider({
      stylesDir: '/nonexistent',
      installedFontsDir: store.dir('font'),
    });
    const noto = await fonts.bundled();
    const named = await loadFontFaces(fonts, new Map());
    if (!noto.ok || !named.ok) throw new Error('fonts missing');
    const painter = await createCanvasKitPainter({
      fonts: noto.value,
      size: canvasSize('16:9'),
      faces: named.value.faces,
    });
    const pixels = (family: string) => drawnPixels(painter, family);
    expect(pixels('Mukta')).not.toBe(pixels('RS Devanagari'));
    painter.dispose();
  });
});

function drawnPixels(painter: DisplayListPainter, family: string): string {
  const { region } = painter.paintDisplayList({
    list: {
      items: [
        {
          kind: 'text',
          text: 'नमस्ते',
          x: 100,
          y: 100,
          font: { family, weight: 800, sizePx: 72 },
          align: 'left',
          color: 'text',
        },
      ],
    },
    theme: defaultTheme(),
    images: { image: () => undefined },
  });
  return region === undefined ? '' : Buffer.from(region.data).toString('base64');
}
