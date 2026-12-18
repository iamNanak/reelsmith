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

async function setUp() {
  const fonts = await createFsFontProvider({ stylesDir: '/nonexistent' }).bundled();
  if (!fonts.ok) throw new Error(fonts.error.message);
  const latin = fonts.value.find((font) => font.role === 'latin')?.bytes;
  if (latin === undefined) throw new Error('no bundled latin font');
  const painter = await createCanvasKitPainter({ fonts: fonts.value, size: SIZE });
  return { painter, latin };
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
});
