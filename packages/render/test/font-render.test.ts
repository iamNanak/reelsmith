import { canvasSize } from '@reelsmith/schema';
import { beforeAll, describe, expect, it } from 'vitest';
import { createCanvasKitPainter } from '../src/adapters/canvaskit-painter.adapter.js';
import { createFsFontProvider } from '../src/adapters/fs-font-provider.adapter.js';
import { loadFontFaces } from '../src/application/font-faces.js';
import { defaultTheme } from '../src/domain/visual-themes.js';
import type { DisplayListPainter } from '../src/ports/display-list-painter.port.js';
import type { BundledFont, FontFace } from '../src/ports/font-provider.port.js';
import type { RgbaRegion } from '../src/ports/surface.port.js';
import type { DisplayItem } from '../src/ports/visual-frames.port.js';

/**
 * Data-visual text in a library family draws that family's own file at the weight asked for.
 * Before the library, 'Inter' was not registered and fell back to bundled Noto Sans Bold.
 */
const SIZE = canvasSize('16:9');
const TEXT = 'Stop editing reels by hand 3.2M';

let bundled: readonly BundledFont[];
let faces: readonly FontFace[];

beforeAll(async () => {
  const fonts = createFsFontProvider({ stylesDir: '/nonexistent' });
  const noto = await fonts.bundled();
  const named = await loadFontFaces(fonts, new Map());
  if (!noto.ok || !named.ok) throw new Error('bundled fonts missing');
  bundled = noto.value;
  faces = named.value.faces;
});

async function painter(withLibrary: boolean): Promise<DisplayListPainter> {
  return createCanvasKitPainter({ fonts: bundled, size: SIZE, ...(withLibrary ? { faces } : {}) });
}

function text(p: DisplayListPainter, font: { family: string; weight: number }, value = TEXT) {
  const item: DisplayItem = {
    kind: 'text',
    text: value,
    x: 100,
    y: 100,
    font: { ...font, sizePx: 72 },
    align: 'left',
    color: 'text',
  };
  const { region } = p.paintDisplayList({
    list: { items: [item] },
    theme: defaultTheme(),
    images: { image: () => undefined },
  });
  if (region === undefined) throw new Error('nothing drawn');
  return region;
}

const same = (a: RgbaRegion, b: RgbaRegion) =>
  a.box.width === b.box.width && Buffer.from(a.data).equals(Buffer.from(b.data));

describe('library fonts in data visuals', { timeout: 60_000 }, () => {
  it("draws 'Inter' 800 with Inter, not the Noto fallback it used to get", async () => {
    const before = text(await painter(false), { family: 'Inter', weight: 800 });
    const library = await painter(true);
    const noto = text(library, { family: 'RS Latin', weight: 800 });
    const inter = text(library, { family: 'Inter', weight: 800 });
    expect(same(before, noto)).toBe(true);
    expect(same(inter, noto)).toBe(false);
    expect(inter.box.width).not.toBe(noto.box.width);
  });

  it("draws each of Inter's weights from its own file", async () => {
    const library = await painter(true);
    const widths = [400, 600, 700, 800].map(
      (weight) => text(library, { family: 'Inter', weight }).box.width,
    );
    expect([...widths].sort((a, b) => a - b)).toEqual(widths);
    expect(new Set(widths).size).toBe(4);
  });

  it('never fakes a weight a family lacks: Bebas Neue 800 is its only (400) file', async () => {
    const library = await painter(true);
    expect(
      same(
        text(library, { family: 'Bebas Neue', weight: 800 }),
        text(library, { family: 'Bebas Neue', weight: 400 }),
      ),
    ).toBe(true);
  });

  it('matches a family name in any case', async () => {
    const library = await painter(true);
    expect(
      same(
        text(library, { family: 'inter', weight: 800 }),
        text(library, { family: 'Inter', weight: 800 }),
      ),
    ).toBe(true);
  });

  it('still falls back to bundled Noto Devanagari for a Latin-only family', async () => {
    const library = await painter(true);
    // No spaces: Inter has a space glyph of its own, so a spaced line would differ in width.
    const hindi = 'नमस्ते';
    expect(
      same(
        text(library, { family: 'Inter', weight: 800 }, hindi),
        text(library, { family: 'RS Devanagari', weight: 800 }, hindi),
      ),
    ).toBe(true);
    expect(
      same(
        text(library, { family: 'Mukta', weight: 800 }, hindi),
        text(library, { family: 'RS Devanagari', weight: 800 }, hindi),
      ),
    ).toBe(false);
  });
});
