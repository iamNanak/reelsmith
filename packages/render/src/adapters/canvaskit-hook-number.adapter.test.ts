import { readFileSync } from 'node:fs';
import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { hookHeaderFrame } from '../domain/hook-header-frame.js';
import { layoutHookHeader } from '../domain/hook-header.js';
import { readCapHeight, readLineMetrics } from '../domain/sfnt-face.js';
import { defaultTheme } from '../domain/visual-themes.js';
import type { RgbaRegion } from '../ports/surface.port.js';
import type { DisplayItem } from '../ports/visual-frames.port.js';
import { createCanvasKitPainter } from './canvaskit-painter.adapter.js';
import { createFsFontProvider } from './fs-font-provider.adapter.js';

/**
 * The hook number sits centred on its plate when CanvasKit really draws it: the paragraph's
 * line box is taller than the font size, so the frame places the line by the font's own ascent
 * and capital height (the digits' ink), not by the font size.
 */
const SIZE = canvasSize('9:16');
const ANTON = new URL(
  '../../test/fixtures/static-style/presets-fixture/fonts/Anton-Regular.ttf',
  import.meta.url,
);

async function setUp() {
  const fonts = await createFsFontProvider({ stylesDir: '/nonexistent' }).bundled();
  if (!fonts.ok) throw new Error(fonts.error.message);
  const latin = fonts.value.find((font) => font.role === 'latin')?.bytes;
  if (latin === undefined) throw new Error('no bundled latin font');
  const painter = await createCanvasKitPainter({ fonts: fonts.value, size: SIZE });
  return { painter, latin };
}

/** First and last columns with any ink. */
function inkColumns(region: RgbaRegion | undefined): { left: number; right: number } {
  if (region === undefined) throw new Error('nothing drawn');
  const { box, data } = region;
  let left = Number.POSITIVE_INFINITY;
  let right = -1;
  for (let y = 0; y < box.height; y += 1) {
    for (let x = 0; x < box.width; x += 1) {
      if ((data[(y * box.width + x) * 4 + 3] ?? 0) < 128) continue;
      left = Math.min(left, box.x + x);
      right = Math.max(right, box.x + x);
    }
  }
  return { left, right };
}

/** First and last rows with any ink. */
function inkRows(region: RgbaRegion | undefined): { top: number; bottom: number } {
  if (region === undefined) throw new Error('nothing drawn');
  const { box, data } = region;
  let top = -1;
  let bottom = -1;
  for (let y = 0; y < box.height; y += 1) {
    for (let x = 0; x < box.width; x += 1) {
      if ((data[(y * box.width + x) * 4 + 3] ?? 0) < 128) continue;
      if (top < 0) top = box.y + y;
      bottom = box.y + y;
      break;
    }
  }
  return { top, bottom };
}

describe('hook number on a real CanvasKit paint', { timeout: 30_000 }, () => {
  it('centres the digits on the plate', async () => {
    const { painter, latin } = await setUp();
    const lines = readLineMetrics(latin);
    const capHeightEm = readCapHeight(latin);
    if (lines === undefined || capHeightEm === undefined) throw new Error('unreadable font');
    const layout = layoutHookHeader({
      ...{ image: false, count: true, textTopY: 900, safeTop: 0, centreX: 540 },
      ...{ maxWidth: 900, minTextPx: 77 },
    });
    const box = layout?.number;
    if (layout === undefined || box === undefined) throw new Error('no number box');
    const list = hookHeaderFrame({
      header: { layout, exit: { fromMs: 5000, toMs: 5200 } },
      cue: { count: { from: 0, to: 4500, grouping: 'none' }, colors: { text: '#FFFFFF' } },
      localMs: 2000,
      measure: (text, fontPx) => text.length * fontPx * 0.6,
      font: { family: 'RS Latin', weight: 700 },
      metrics: { ascentEm: lines.ascentEm, capHeightEm },
    });
    const text = list.items.filter((item): item is DisplayItem => item.kind === 'text');
    const painted = painter.paintDisplayList({
      list: { items: text },
      theme: defaultTheme(),
      images: { image: () => undefined },
    });
    const ink = inkRows(painted.region);
    const plateCentre = box.top + box.height / 2;
    expect(Math.abs((ink.top + ink.bottom) / 2 - plateCentre)).toBeLessThanOrEqual(2);
    expect(ink.top).toBeGreaterThanOrEqual(box.top);
    expect(ink.bottom).toBeLessThanOrEqual(box.top + box.height);
    painter.dispose();
  });

  it('measures text the way it draws it, fallback fonts included', async () => {
    const fonts = await createFsFontProvider({ stylesDir: '/nonexistent' }).bundled();
    if (!fonts.ok) throw new Error(fonts.error.message);
    const anton = new Uint8Array(readFileSync(ANTON));
    const faces = [{ family: 'Anton', weight: 400, bytes: anton }];
    const painter = await createCanvasKitPainter({ fonts: fonts.value, size: SIZE, faces });
    // Anton has no Devanagari: "लाख" comes from the bundled Devanagari face.
    const font = { family: 'Anton', weight: 400, sizePx: 150 };
    const text = '72 लाख';
    const width = painter.measureDisplayText(text, font);
    const item: DisplayItem = {
      kind: 'text',
      text,
      x: 100,
      y: 300,
      font,
      align: 'left',
      color: 'text',
    };
    const painted = painter.paintDisplayList({
      list: { items: [item] },
      theme: defaultTheme(),
      images: { image: () => undefined },
    });
    const ink = inkColumns(painted.region);
    // Advance width vs ink: side bearings only, a few px either way.
    expect(Math.abs(ink.right - ink.left + 1 - width)).toBeLessThanOrEqual(12);
    // The cue measurer (one font, no fallback) counts "लाख" as missing-glyph boxes instead.
    const cue = painter.measureCueText({
      text,
      sizePx: 150,
      font: { name: 'Anton', bytes: anton },
    });
    expect(Math.abs(cue - width)).toBeGreaterThan(20);
    painter.dispose();
  });
});
