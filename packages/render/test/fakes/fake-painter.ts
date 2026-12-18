import { engineError, err, ok } from '@reelsmith/schema';
import { padAndClip } from '../../src/domain/alpha-bounds.js';
import type { CaptionPaint } from '../../src/domain/caption-paint.js';
import type { Rect, Size } from '../../src/domain/geometry.js';
import { isObject } from '../../src/domain/lottie-json.js';
import { graphemeCount, graphemes } from '../../src/domain/scripts.js';
import type {
  DisplayListPainter,
  DisplayTextMeasurer,
} from '../../src/ports/display-list-painter.port.js';
import type { LayerPainter } from '../../src/ports/layer-painter.port.js';
import type { RgbaRegion } from '../../src/ports/surface.port.js';
import { fakePaintDisplayList } from './fake-display-list.js';

/**
 * Painter without fonts or Lottie: every grapheme is half the font size wide, Han characters
 * count as missing, a cue is a box whose opacity follows the frame, and captions are boxes.
 */
/** The cue box on the 1080-wide design frame; it scales with the cue's destination. */
const CUE_BOX: Rect = { x: 90, y: 560, width: 900, height: 400 };
const NINE_SIXTEEN: Size = { width: 1080, height: 1920 };
const HAN = /\p{Script=Han}/u;

function fill(box: Rect, rgba: readonly number[]): Uint8Array {
  const data = new Uint8Array(box.width * box.height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return data;
}

/** '#RRGGBB' or '#RRGGBBAA' (the fake ignores alpha). */
function rgb(hex: string): number[] {
  const value = Number.parseInt(hex.slice(1, 7), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function drawRuns(paint: CaptionPaint, box: Rect): Uint8Array {
  const data = new Uint8Array(box.width * box.height * 4);
  // Hidden runs (a reveal look's unsaid units) are laid out but not drawn, like the real painter.
  for (const run of paint.runs.filter((r) => r.hidden !== true)) {
    const width = Math.round(graphemeCount(run.text) * paint.fontPx * 0.5);
    for (let row = 0; row < Math.min(paint.fontPx, box.height); row += 1) {
      const y = run.y - box.y + row;
      const x = Math.max(0, run.x - box.x);
      const count = Math.max(0, Math.min(width, box.width - x));
      const start = (y * box.width + x) * 4;
      if (y >= 0 && y < box.height)
        data.set(fill({ ...box, width: count, height: 1 }, [...rgb(run.color), 255]), start);
    }
  }
  return data;
}

function cueBox(dest: Rect, size: Size): Rect | undefined {
  const s = dest.width / NINE_SIXTEEN.width;
  const placed = {
    x: dest.x + CUE_BOX.x * s,
    y: dest.y + CUE_BOX.y * s,
    width: CUE_BOX.width * s,
    height: CUE_BOX.height * s,
  };
  return padAndClip(placed, 0, size);
}

function fakeCue(box: Rect | undefined) {
  let last: { frame: number; region: RgbaRegion } | undefined;
  return {
    paint(frame: number) {
      if (box === undefined) return undefined;
      if (last?.frame === frame) return last.region;
      const alpha = Math.min(255, Math.round(frame * 10));
      last = { frame, region: { box, data: fill(box, [255, 0, 0, alpha]) } };
      return last.region;
    },
    dispose: () => undefined,
  };
}

export function createFakePainter(
  size: Size = NINE_SIXTEEN,
): LayerPainter & DisplayListPainter & DisplayTextMeasurer {
  return {
    paintDisplayList: (paint) => fakePaintDisplayList(paint, size),
    // As fake-display-list.ts draws text: half the font size a character.
    measureDisplayText: (text, font) => graphemeCount(text) * font.sizePx * 0.5,
    measurer: {
      measure: (text, fontPx) => graphemeCount(text) * fontPx * 0.5,
      fontMetrics: (fontPx) => ({ ascent: fontPx, capHeight: 0.7 * fontPx, descent: 0.2 * fontPx }),
    },
    measureCueText: ({ text, sizePx }) => graphemeCount(text) * sizePx * 0.5,
    missingGlyphs: (text) => [...new Set(graphemes(text).filter((g) => HAN.test(g)))],
    loadCue(template) {
      if (!isObject(template.lottie) || !Array.isArray(template.lottie.layers)) {
        return err(engineError('TEMPLATE_INVALID', 'The fake player could not read it.'));
      }
      return ok(fakeCue(cueBox(template.dest, size)));
    },
    paintCaption(paint) {
      const box = padAndClip(paint.box, 0, size);
      if (box === undefined || paint.runs.length === 0) return undefined;
      return { box, data: drawRuns(paint, box) };
    },
    dispose: () => undefined,
  };
}
