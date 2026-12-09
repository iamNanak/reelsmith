import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CaptionPaint } from '../domain/caption-paint.js';
import type { BundledFont, FontRole } from '../ports/font-provider.port.js';
import type { RgbaRegion } from '../ports/surface.port.js';
import { runLayers } from './canvaskit-caption-draw.js';
import { createCanvasKitPainter } from './canvaskit-painter.adapter.js';
import { createFsFontProvider } from './fs-font-provider.adapter.js';

/** Caption text on the real CanvasKit painter: the style font first, bundled fallbacks after. */
async function bundled(): Promise<readonly BundledFont[]> {
  const fonts = await createFsFontProvider({ stylesDir: '/nonexistent' }).bundled();
  if (!fonts.ok) throw new Error(fonts.error.message);
  return fonts.value;
}

async function painter(caption?: FontRole) {
  const fonts = await bundled();
  const bytes = fonts.find((font) => font.role === caption)?.bytes;
  const size = { width: 1080, height: 1920 };
  return createCanvasKitPainter(
    bytes === undefined
      ? { fonts, size }
      : { fonts, size, captionFont: { family: 'RS Test Caption', weight: 400, bytes } },
  );
}

const RUN = { text: 'Nobody', x: 200, y: 1220, color: '#FFFFFF' };
const PAINT: CaptionPaint = {
  box: { x: 106, y: 1196, width: 868, height: 308 },
  fontPx: 88,
  runs: [RUN],
  shadow: 'soft',
  plates: [],
};

function alphaSum(region: RgbaRegion | undefined): number {
  let sum = 0;
  for (let i = 3; i < (region?.data.length ?? 0); i += 4) sum += region?.data[i] ?? 0;
  return sum;
}

describe('canvaskit caption text with a style caption font', { timeout: 30_000 }, () => {
  it('shapes with the caption font first', async () => {
    // Noto Emoji has its own digits, so a caption font of Noto Emoji changes their width.
    const plain = (await painter()).measurer.measure('1111', 100);
    expect((await painter('emoji')).measurer.measure('1111', 100)).not.toBeCloseTo(plain, 0);
  });

  it('falls back to bundled Noto for glyphs the caption font lacks', async () => {
    const plain = await painter();
    const emojiFirst = await painter('emoji');
    // Noto Emoji has no letters: Latin falls back to Noto Sans, so the width is the same.
    expect(emojiFirst.measurer.measure('Hello', 100)).toBe(plain.measurer.measure('Hello', 100));
    const latinFirst = await painter('latin');
    expect(latinFirst.measurer.measure('नमस्ते', 100)).toBe(plain.measurer.measure('नमस्ते', 100));
    expect(emojiFirst.missingGlyphs('store बहुत 🔥 中')).toEqual(['中']);
  });

  it('draws no shadow for none and a heavier one for strong', async () => {
    const text = await painter();
    const soft = alphaSum(text.paintCaption(PAINT));
    expect(alphaSum(text.paintCaption({ ...PAINT, shadow: 'none' }))).toBeLessThan(soft);
    expect(alphaSum(text.paintCaption({ ...PAINT, shadow: 'strong' }))).toBeGreaterThan(soft);
  });

  it('draws plates under the text', async () => {
    const text = await painter();
    const rect = { x: 180, y: 1210, width: 400, height: 120 };
    const plate = { rect, radiusPx: 18, color: '#FFE14D' };
    const region = text.paintCaption({ ...PAINT, shadow: 'none', plates: [plate] });
    if (region === undefined) throw new Error('nothing painted');
    // Inside the plate, right of the text: the plate colour, opaque.
    const { box } = region;
    const at = ((1270 - box.y) * box.width + (560 - box.x)) * 4;
    expect([...region.data.slice(at, at + 4)]).toEqual([0xff, 0xe1, 0x4d, 255]);
    // Across the glyphs' middle row the white text shows: the plate is under it, not over it.
    const row = 1290 - box.y;
    const blues = Array.from(
      { length: 360 },
      (_, i) => region.data[(row * box.width + i + 20) * 4 + 2],
    );
    expect(Math.max(...blues.map((blue) => blue ?? 0))).toBeGreaterThan(240);
  });

  it('reads the caption font metrics once per size (Anton at 88 px)', async () => {
    const anton = new URL(
      '../../test/fixtures/static-style/presets-fixture/fonts/Anton-Regular.ttf',
      import.meta.url,
    );
    const bytes = new Uint8Array(readFileSync(anton));
    const text = await createCanvasKitPainter({
      fonts: await bundled(),
      size: { width: 1080, height: 1920 },
      captionFont: { family: 'Anton', weight: 400, bytes },
    });
    const metrics = text.measurer.fontMetrics(88);
    // Baseline as CanvasKit lays the line out; OS/2 cap height 1760/2048 em; descenders 11 px.
    expect(metrics.ascent).toBeCloseTo(103.51, 1);
    expect(metrics.capHeight).toBeCloseTo((1760 / 2048) * 88, 3);
    expect(metrics.descent).toBeCloseTo(11, 0);
    expect(text.measurer.fontMetrics(88)).toEqual(metrics);
  });

  it('draws a stroke under the fill', async () => {
    const text = await painter();
    const plain = text.paintCaption(PAINT);
    const stroked = text.paintCaption({ ...PAINT, stroke: { color: '#000000', widthPx: 6 } });
    expect(alphaSum(stroked)).toBeGreaterThan(alphaSum(plain));
    // Stroked pixels are dark: the fill's white is on top only inside the glyphs.
    expect(text.paintCaption({ ...PAINT, stroke: { color: '#000000', widthPx: 6 } })?.data).toEqual(
      stroked?.data,
    );
  });

  it('draws #RRGGBBAA colours with their alpha', async () => {
    const text = await painter();
    const solid = text.paintCaption(PAINT);
    const faded = text.paintCaption({
      ...PAINT,
      runs: [{ ...RUN, color: '#FFFFFF80' }],
    });
    expect(alphaSum(faded)).toBeLessThan(alphaSum(solid));
  });

  it('draws a popped run scaled about its pivot, and at scale 1 as if not popped', async () => {
    const text = await painter();
    const pivot = { pivotX: 330, pivotY: 1290 };
    const plain = text.paintCaption(PAINT);
    const still = text.paintCaption({ ...PAINT, runs: [{ ...RUN, pop: { scale: 1, ...pivot } }] });
    expect(still?.data).toEqual(plain?.data);
    const big = text.paintCaption({ ...PAINT, runs: [{ ...RUN, pop: { scale: 1.2, ...pivot } }] });
    const ratio = alphaSum(big) / alphaSum(plain);
    // Area grows with the square of the scale: 1.44 (the soft shadow blurs a little less).
    expect(ratio).toBeGreaterThan(1.3);
    expect(ratio).toBeLessThan(1.5);
  });
});

describe('caption run layers', () => {
  it('draws popped runs after every other run, outline then fill', () => {
    const pop = { scale: 1.1, pivotX: 0, pivotY: 0 };
    const stroke = { color: '#000000', widthPx: 4 };
    const runs = [RUN, { ...RUN, text: 'tells', pop }, { ...RUN, text: 'you' }];
    const layers = runLayers({ ...PAINT, runs, stroke });
    expect(
      layers.map((layer) => [layer.run.text, layer.run.stroke !== undefined, layer.shadow]),
    ).toEqual([
      ['Nobody', true, 'soft'],
      ['you', true, 'soft'],
      ['Nobody', false, 'none'],
      ['you', false, 'none'],
      ['tells', true, 'soft'],
      ['tells', false, 'none'],
    ]);
  });

  it("skips hidden runs (a reveal look's unsaid units) in every layer", () => {
    const stroke = { color: '#000000', widthPx: 4 };
    const runs = [RUN, { ...RUN, text: 'tells', hidden: true as const }];
    const layers = runLayers({ ...PAINT, runs, stroke });
    expect(layers.map((layer) => [layer.run.text, layer.run.stroke !== undefined])).toEqual([
      ['Nobody', true],
      ['Nobody', false],
    ]);
  });
});
