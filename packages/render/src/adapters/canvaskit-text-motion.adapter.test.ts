import { describe, expect, it } from 'vitest';
import type { CaptionPaint } from '../domain/caption-paint.js';
import type { RgbaRegion } from '../ports/surface.port.js';
import { createCanvasKitPainter } from './canvaskit-painter.adapter.js';
import { createFsFontProvider } from './fs-font-provider.adapter.js';

/** The style-pack run looks on the real CanvasKit painter: glow, gradient, wipe, entrance, tilt. */
async function painter() {
  const fonts = await createFsFontProvider({ stylesDir: '/nonexistent' }).bundled();
  if (!fonts.ok) throw new Error(fonts.error.message);
  return createCanvasKitPainter({ fonts: fonts.value, size: { width: 1080, height: 1920 } });
}

const RUN = { text: 'NOBODY', x: 200, y: 1220, color: '#FFFFFF' };
const PAINT: CaptionPaint = {
  box: { x: 106, y: 1196, width: 868, height: 308 },
  fontPx: 88,
  runs: [RUN],
  shadow: 'none',
  plates: [],
};

const at = (data: Uint8Array, i: number) => data[i] ?? 0;

function pixels(region: RgbaRegion | undefined) {
  const data = region?.data ?? new Uint8Array();
  const width = region?.box.width ?? 1;
  const sums = { alpha: 0, blue: 0, green: { left: 0, right: 0 } };
  for (let i = 0; i < data.length; i += 4) {
    sums.alpha += at(data, i + 3);
    sums.blue += at(data, i + 2);
    const column = (i / 4) % width;
    if (column < 200) sums.green.left += at(data, i + 1);
    if (column > 400) sums.green.right += at(data, i + 1);
  }
  return sums;
}

describe('canvaskit caption run looks', { timeout: 30_000 }, () => {
  it('a glow spreads ink around the text', async () => {
    const text = await painter();
    const plain = pixels(text.paintCaption(PAINT)).alpha;
    const glow = { ...PAINT, shadow: { glow: '#FF3EA5', blurPx: 18 } };
    expect(pixels(text.paintCaption(glow)).alpha).toBeGreaterThan(plain * 1.5);
  });

  it('a gradient fill changes the colour, not the shape', async () => {
    const text = await painter();
    const plain = pixels(text.paintCaption(PAINT));
    const gradient = { from: '#FF0000', to: '#FFFF00', width: 400 };
    const graded = pixels(text.paintCaption({ ...PAINT, runs: [{ ...RUN, gradient }] }));
    expect(Math.abs(graded.alpha / plain.alpha - 1)).toBeLessThan(0.05);
    expect(graded.blue).toBeLessThan(plain.blue / 10);
    // Red at the word's left end, yellow at its right: green rises across it.
    expect(graded.green.left * 3).toBeLessThan(graded.green.right);
  });

  it('a wipe recolours only the share it has reached', async () => {
    const text = await painter();
    const wiped = (share: number) => {
      const wipe = { color: '#000000', share, width: 400 };
      return pixels(text.paintCaption({ ...PAINT, runs: [{ ...RUN, wipe }] })).blue;
    };
    const none = wiped(0);
    const half = wiped(0.5);
    expect(half).toBeLessThan(none);
    expect(wiped(1)).toBeLessThan(half);
  });

  it("a bare wipe draws the text it has reached without the look's stroke", async () => {
    const text = await painter();
    const stroked = { ...PAINT, stroke: { color: '#000000', widthPx: 6 } };
    const inked = (wipe: { share: number; bare?: true }) => {
      const run = { ...RUN, wipe: { color: '#111111', width: 400, ...wipe } };
      return pixels(text.paintCaption({ ...stroked, runs: [run] })).alpha;
    };
    const plain = pixels(text.paintCaption(PAINT)).alpha;
    expect(inked({ share: 1 })).toBeGreaterThan(plain * 1.3);
    expect(Math.abs(inked({ share: 1, bare: true }) / plain - 1)).toBeLessThan(0.05);
    expect(inked({ share: 0.5, bare: true })).toBeGreaterThan(plain * 1.1);
  });

  it('an entering run is fainter, and a tilt keeps its ink', async () => {
    const text = await painter();
    const plain = pixels(text.paintCaption(PAINT)).alpha;
    const enter = { alpha: 0.5, dy: 10 };
    const faint = pixels(text.paintCaption({ ...PAINT, runs: [{ ...RUN, enter }] })).alpha;
    expect(faint).toBeLessThan(plain * 0.6);
    expect(faint).toBeGreaterThan(plain * 0.4);
    const tilt = { deg: 2, dy: 3, pivotX: 400, pivotY: 1270 };
    const tilted = pixels(text.paintCaption({ ...PAINT, runs: [{ ...RUN, tilt }] })).alpha;
    expect(Math.abs(tilted / plain - 1)).toBeLessThan(0.05);
  });
});
