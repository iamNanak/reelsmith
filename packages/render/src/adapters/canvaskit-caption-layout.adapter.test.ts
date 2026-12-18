import { describe, expect, it } from 'vitest';
import { captionLineFits, layoutCaptionPage } from '../domain/caption-layout.js';
import { buildCaptionPages } from '../domain/caption-pages.js';
import { captionLookFor, captionPaintFor } from '../domain/caption-paint.js';
import type { CaptionUnit } from '../domain/caption-units.js';
import { frameLayout } from '../domain/frame-layout.js';
import type { RgbaRegion } from '../ports/surface.port.js';
import { drawPlates } from './canvaskit-caption-draw.js';
import { createCanvasKitPainter } from './canvaskit-painter.adapter.js';
import {
  createStage,
  deleteStage,
  loadCanvasKit,
  readRegion,
} from './canvaskit-runtime.adapter.js';
import { createFsFontProvider } from './fs-font-provider.adapter.js';

/**
 * Caption layout and caption paint on the real CanvasKit fonts: every line the layout places
 * is drawn on exactly that line. The painter never wraps a run, so the ink of a page never
 * reaches past its laid-out lines, for Latin, Devanagari and mixed text.
 */
const SIZE = { width: 1080, height: 1920 };
const LOOK = captionLookFor(frameLayout(SIZE, SIZE));
const OPTIONS = { maxWidth: LOOK.safeBox.width, fontPx: LOOK.fontPx, minFontPx: LOOK.minFontPx };
/** The shadow (offset 4 px, blur 10 px) reaches a little past the glyphs. */
const SHADOW_PX = 40;

const SENTENCES = {
  latin: 'Midnight Samwanga? Nobody tells you this about running a store',
  devanagari: 'विकिपीटिया पे मुझे जाईए, तो आप आप एसे क्यो बोलती है',
  mixed: 'तो basically मेरा पहला store एक weekend project था',
};

/** Back-to-back units 300 ms long with 20 ms gaps (no pauses, no sentence ends inside). */
function units(sentence: string): CaptionUnit[] {
  return sentence.split(' ').map((text, i) => {
    const startMs = i * 320;
    return {
      words: [i],
      text,
      emphasis: false,
      startMs,
      endMs: startMs + 300,
      highlightEndMs: startMs + 320,
    };
  });
}

async function painter() {
  const fonts = await createFsFontProvider({ stylesDir: '/nonexistent' }).bundled();
  if (!fonts.ok) throw new Error(fonts.error.message);
  return createCanvasKitPainter({ fonts: fonts.value, size: SIZE });
}

/** First and last rows (frame pixels) with any ink in the region. */
function inkRows(region: RgbaRegion): { top: number; bottom: number } {
  const { box, data } = region;
  let top = Number.POSITIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (let i = 3; i < data.length; i += 4) {
    if ((data[i] ?? 0) === 0) continue;
    const row = box.y + Math.floor((i - 3) / 4 / box.width);
    top = Math.min(top, row);
    bottom = Math.max(bottom, row);
  }
  return { top, bottom };
}

describe('caption layout and paint agree (real fonts)', { timeout: 60_000 }, () => {
  it.each(Object.entries(SENTENCES))(
    'fits every %s line in the box without re-wrapping',
    async (_, sentence) => {
      const text = await painter();
      const pages = buildCaptionPages(units(sentence), captionLineFits(text.measurer, OPTIONS));
      for (const page of pages) {
        const layout = layoutCaptionPage(page, text.measurer, OPTIONS);
        expect(layout.issues).toEqual([]);
        expect(layout.lines).toHaveLength(page.lines.length);
        expect(layout.lines.every((line) => line.width <= OPTIONS.maxWidth)).toBe(true);
        const paint = captionPaintFor(layout, undefined, LOOK);
        const region = text.paintCaption(paint);
        if (region === undefined) throw new Error('nothing painted');
        const lineHeightPx = Math.round(layout.fontPx * LOOK.lineHeight);
        const { top, bottom } = inkRows(region);
        const firstTop = Math.min(...paint.runs.map((run) => run.y));
        expect(top).toBeGreaterThanOrEqual(firstTop - SHADOW_PX);
        expect(bottom).toBeLessThanOrEqual(
          firstTop + layout.lines.length * lineHeightPx + SHADOW_PX,
        );
      }
      text.dispose();
    },
  );

  it.each(Object.entries(SENTENCES))(
    'paints a %s run wider than the box on one line',
    async (_, sentence) => {
      const text = await painter();
      const run = { text: sentence, x: LOOK.safeBox.x, y: 1200, color: '#FFFFFF' };
      expect(text.measurer.measure(sentence, LOOK.fontPx)).toBeGreaterThan(OPTIONS.maxWidth);
      const box = { x: 0, y: 1100, width: SIZE.width, height: 500 };
      const region = text.paintCaption({
        box,
        fontPx: LOOK.fontPx,
        runs: [run],
        shadow: 'soft',
        plates: [],
      });
      if (region === undefined) throw new Error('nothing painted');
      const { bottom } = inkRows(region);
      expect(bottom).toBeLessThanOrEqual(
        run.y + Math.round(LOOK.fontPx * LOOK.lineHeight) + SHADOW_PX,
      );
      text.dispose();
    },
  );
});

describe('drawPlates', () => {
  it('drawPlates with outline fills the polygon', async () => {
    const ck = await loadCanvasKit();
    const stage = createStage(ck, { width: 40, height: 20 });
    try {
      const canvas = stage.surface.getCanvas();
      canvas.clear(ck.TRANSPARENT);
      const rect = { x: 0, y: 0, width: 40, height: 20 };
      const outline = [
        { x: 20, y: 0 },
        { x: 40, y: 20 },
        { x: 0, y: 20 },
      ];
      drawPlates(stage, canvas, [{ rect, radiusPx: 0, color: '#FF0000', outline }]);
      const pixels = readRegion(stage, canvas, rect);
      const pixel = (x: number, y: number) => [
        ...pixels.slice((y * 40 + x) * 4, (y * 40 + x) * 4 + 4),
      ];
      expect(pixel(20, 12)).toEqual([255, 0, 0, 255]);
      expect(pixel(1, 1)[3]).toBe(0);
    } finally {
      deleteStage(stage);
    }
  });
});
