import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { layoutCaptionPage } from '../domain/caption-layout.js';
import type { CaptionPage } from '../domain/caption-pages.js';
import { captionLookFor, captionPaintFor } from '../domain/caption-paint.js';
import type { TextRun } from '../domain/caption-runs.js';
import type { CaptionUnit } from '../domain/caption-units.js';
import { frameLayout } from '../domain/frame-layout.js';
import type { RgbaRegion } from '../ports/surface.port.js';
import { createCanvasKitPainter } from './canvaskit-painter.adapter.js';
import { createFsFontProvider } from './fs-font-provider.adapter.js';

/**
 * Mixed numeral and Devanagari pages in a Latin display face (Anton, mural's): Devanagari
 * falls back to Noto, whose taller ascent used to lift a pure-Devanagari word above its line
 * and into the line above. Every word now sits on its line's baseline, and the lines' glyph
 * ink never overlaps.
 */
const SIZE = { width: 1080, height: 1920 };
const ANTON = fileURLToPath(
  new URL('../../../../styles/mural/fonts/Anton-Regular.ttf', import.meta.url),
);
const LOOK = { ...captionLookFor(frameLayout(SIZE, SIZE)), fontPx: 88, lineHeight: 1.15 };
const OPTIONS = { maxWidth: LOOK.safeBox.width, fontPx: 88, minFontPx: 77 };

const PAGES = [
  ['₹1,50,000 की बचत,', 'सिर्फ दो साल में.'],
  ['डेढ़ लाख रुपये की बचत,', 'सिर्फ दो साल में.'],
  ['₹50,000 महीना, never', 'ज़्यादा नहीं, सिर्फ़ यही'],
];

function page(lines: readonly string[]): CaptionPage {
  let i = 0;
  const unitsOf = (line: string): CaptionUnit[] =>
    line.split(' ').map((text) => {
      i += 1;
      return {
        words: [i],
        text,
        emphasis: false,
        startMs: i * 300,
        endMs: i * 300 + 280,
        highlightEndMs: i * 300 + 300,
      };
    });
  const lineUnits = lines.map(unitsOf);
  const all = lineUnits.flat();
  return {
    lines: lineUnits,
    startMs: all[0]?.startMs ?? 0,
    endMs: all.at(-1)?.endMs ?? 0,
  };
}

async function painter() {
  const fonts = await createFsFontProvider({ stylesDir: '/nonexistent' }).bundled();
  if (!fonts.ok) throw new Error(fonts.error.message);
  const captionFont = { family: 'Anton', weight: 400, bytes: new Uint8Array(readFileSync(ANTON)) };
  return createCanvasKitPainter({ fonts: fonts.value, size: SIZE, captionFont });
}

function inkRows(region: RgbaRegion | undefined): { top: number; bottom: number } {
  if (region === undefined) throw new Error('nothing painted');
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

const BOX = { x: 0, y: 900, width: SIZE.width, height: 900 };

function bare(runs: readonly TextRun[]) {
  return { box: BOX, fontPx: 88, runs, shadow: 'none' as const, plates: [] };
}

describe('mixed-script caption lines (real fonts)', { timeout: 60_000 }, () => {
  it.each(PAGES)('keeps the ink of "%s" off the line below', async (...lines) => {
    const text = await painter();
    const layout = layoutCaptionPage(page(lines), text.measurer, OPTIONS);
    const paint = captionPaintFor(layout, undefined, LOOK);
    const rows = [...new Set(paint.runs.map((run) => run.y))].sort((a, b) => a - b);
    expect(rows).toHaveLength(2);
    const ink = rows.map((y) =>
      inkRows(text.paintCaption(bare(paint.runs.filter((run) => run.y === y)))),
    );
    expect(ink[0]?.bottom ?? 0).toBeLessThan(ink[1]?.top ?? 0);
    text.dispose();
  });

  it('puts a Devanagari-only word on the same baseline as its punctuated neighbour', async () => {
    const text = await painter();
    const at = (word: string) =>
      inkRows(text.paintCaption(bare([{ text: word, x: 100, y: 1200, color: '#FFFFFF' }])));
    expect(Math.abs(at('सिर्फ').top - at('सिर्फ,').top)).toBeLessThanOrEqual(1);
    expect(Math.abs(at('की').bottom - at('की.').bottom)).toBeLessThanOrEqual(1);
    text.dispose();
  });
});
