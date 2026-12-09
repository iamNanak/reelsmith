import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CaptionPaint } from '../domain/caption-paint.js';
import type { BundledFont, FontFace, FontRole } from '../ports/font-provider.port.js';
import type { RgbaRegion } from '../ports/surface.port.js';
import { runLayers } from './canvaskit-caption-draw.js';
import { createCanvasKitPainter } from './canvaskit-painter.adapter.js';
import { createFsFontProvider } from './fs-font-provider.adapter.js';

/**
 * The translated second line on the real CanvasKit painter: each translation run at its own
 * size, in the translation's own font first (when the style gives one), then the bundled
 * fallbacks (B12, B15). Without a translation font it uses the caption chain.
 */
const SIZE = { width: 1080, height: 1920 };
const ANTON = new URL(
  '../../test/fixtures/static-style/presets-fixture/fonts/Anton-Regular.ttf',
  import.meta.url,
);
const anton: FontFace = {
  family: 'Anton',
  weight: 400,
  bytes: new Uint8Array(readFileSync(ANTON)),
};

async function bundled(): Promise<readonly BundledFont[]> {
  const fonts = await createFsFontProvider({ stylesDir: '/nonexistent' }).bundled();
  if (!fonts.ok) throw new Error(fonts.error.message);
  return fonts.value;
}

async function bundledFace(role: FontRole, family: string): Promise<FontFace> {
  const bytes = (await bundled()).find((font) => font.role === role)?.bytes;
  if (bytes === undefined) throw new Error(`no bundled ${role} font`);
  return { family, weight: 400, bytes };
}

async function painter(fonts: { caption?: FontFace; translation?: FontFace } = {}) {
  return createCanvasKitPainter({
    fonts: await bundled(),
    size: SIZE,
    ...(fonts.caption === undefined ? {} : { captionFont: fonts.caption }),
    ...(fonts.translation === undefined ? {} : { translationFont: fonts.translation }),
  });
}

const MAIN = { text: 'Nobody', x: 200, y: 1220, color: '#FFFFFF' };
const PAINT: CaptionPaint = {
  box: { x: 106, y: 1100, width: 868, height: 400 },
  fontPx: 88,
  runs: [MAIN],
  shadow: 'soft',
  plates: [],
};

function alphaSum(region: RgbaRegion | undefined): number {
  let sum = 0;
  for (let i = 3; i < (region?.data.length ?? 0); i += 4) sum += region?.data[i] ?? 0;
  return sum;
}

/** One translation run of `text` at `fontPx` under the main run. */
function withSecond(text: string, fontPx = 62): CaptionPaint {
  return { ...PAINT, runs: [MAIN, { text, x: 200, y: 1340, color: '#FFE14D', fontPx }] };
}

describe('translation runs on the canvaskit painter', { timeout: 30_000 }, () => {
  it('draws a translation run at its own size, not the paint size', async () => {
    const text = await painter();
    const second = { text: 'esto', x: 200, y: 1340, color: '#FFFFFF' };
    const small = text.paintCaption({ ...PAINT, runs: [{ ...second, fontPx: 62 }] });
    const large = text.paintCaption({ ...PAINT, runs: [second] });
    expect(alphaSum(small)).toBeLessThan(alphaSum(large));
    // Without a translation font, a translation run draws as a main run at that size would.
    const asMain = text.paintCaption({ ...PAINT, fontPx: 62, runs: [second] });
    expect(small?.data).toEqual(asMain?.data);
  });

  it("draws translation runs in the translation's own font first", async () => {
    // Noto Emoji has its own digits, so a translation font of Noto Emoji changes their shapes.
    const own = await painter({ translation: await bundledFace('emoji', 'RS Test Translation') });
    const plain = await painter();
    expect(own.translation?.measurer.measure('1111', 100)).not.toBeCloseTo(
      plain.measurer.measure('1111', 100),
      0,
    );
    expect(own.paintCaption(withSecond('1111'))?.data).not.toEqual(
      plain.paintCaption(withSecond('1111'))?.data,
    );
    // The main runs keep the caption chain.
    expect(own.measurer.measure('1111', 100)).toBe(plain.measurer.measure('1111', 100));
    expect(own.paintCaption(PAINT)?.data).toEqual(plain.paintCaption(PAINT)?.data);
  });

  it('has no translation chain of its own without a translation font', async () => {
    expect((await painter({ caption: anton })).translation).toBeUndefined();
  });

  it('draws Devanagari under Latin and Latin under Devanagari with no missing glyph (B12)', async () => {
    const latin = await painter({ caption: anton });
    expect(latin.missingGlyphs('कोई नहीं बताता')).toEqual([]);
    const plainLatin = alphaSum(latin.paintCaption(PAINT));
    expect(alphaSum(latin.paintCaption(withSecond('कोई नहीं बताता')))).toBeGreaterThan(plainLatin);
    const devanagari = await painter({
      caption: await bundledFace('devanagari', 'RS Test Caption'),
      translation: anton,
    });
    expect(devanagari.translation?.missingGlyphs('Nobody tells you')).toEqual([]);
    const hindi = { ...PAINT, runs: [{ ...MAIN, text: 'कोई' }] };
    const both = {
      ...hindi,
      runs: [...hindi.runs, { ...MAIN, text: 'Nobody', y: 1340, fontPx: 62 }],
    };
    expect(alphaSum(devanagari.paintCaption(both))).toBeGreaterThan(
      alphaSum(devanagari.paintCaption(hindi)),
    );
  });

  it('falls back to Noto Emoji for emoji in the translation (B15)', async () => {
    const own = await painter({ translation: anton });
    const plain = await painter();
    expect(own.translation?.missingGlyphs('wow 🔥')).toEqual([]);
    expect(own.translation?.measurer.measure('🔥', 62)).toBe(plain.measurer.measure('🔥', 62));
  });

  it('reports characters the translation chain cannot draw (B14)', async () => {
    const own = await painter({ translation: anton });
    expect(own.translation?.missingGlyphs('东京 Tokyo')).toEqual(['东', '京']);
  });

  it("reads the translation font's own metrics for its plates", async () => {
    const own = await painter({ translation: anton });
    const plain = await painter();
    const metrics = own.translation?.measurer.fontMetrics(62);
    expect(metrics?.capHeight).toBeCloseTo((1760 / 2048) * 62, 3);
    expect(metrics).not.toEqual(plain.measurer.fontMetrics(62));
  });
});

describe('translation run layers', () => {
  it('outlines and shadows a translation run like any other, keeping its size', () => {
    const stroke = { color: '#000000', widthPx: 4 };
    const second = { ...MAIN, text: 'esto', fontPx: 62 };
    const layers = runLayers({ ...PAINT, runs: [MAIN, second], stroke });
    expect(
      layers.map((layer) => [
        layer.run.text,
        layer.run.fontPx,
        layer.run.stroke !== undefined,
        layer.shadow,
      ]),
    ).toEqual([
      ['Nobody', undefined, true, 'soft'],
      ['esto', 62, true, 'soft'],
      ['Nobody', undefined, false, 'none'],
      ['esto', 62, false, 'none'],
    ]);
  });
});
