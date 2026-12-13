import type { Paragraph } from 'canvaskit-wasm';
import type { InkExtent } from '../ports/text-measurer.port.js';
import { makeParagraph } from './canvaskit-paragraph.js';
import type { Fonts } from './canvaskit-font-chain.js';
import { freeSurface, makeRasterSurface, type CkStage } from './canvaskit-runtime.adapter.js';

/**
 * The real ink of shaped text above and below its baseline: the paragraph is drawn on a
 * scratch surface and its alpha rows are scanned, so matras, the Devanagari headline and
 * fallback-font glyphs all count. Cached by chain, size and text.
 */
function inkRows(alpha: Uint8Array, width: number): { first: number; last: number } {
  let first = -1;
  let last = -1;
  for (let i = 3; i < alpha.length; i += 4) {
    if ((alpha[i] ?? 0) === 0) continue;
    const row = Math.floor((i - 3) / 4 / width);
    if (first < 0) first = row;
    last = row;
  }
  return { first, last };
}

function scan(stage: CkStage, paragraph: Paragraph, fontPx: number): InkExtent {
  const { ck } = stage;
  const width = Math.ceil(paragraph.getMaxIntrinsicWidth()) + 2 * fontPx;
  const height = 4 * fontPx;
  const surface = makeRasterSurface(ck, width, height);
  if (surface === null) return { above: 0, below: 0 };
  const canvas = surface.getCanvas();
  canvas.clear(ck.TRANSPARENT);
  canvas.drawParagraph(paragraph, fontPx, fontPx);
  const info = {
    width,
    height,
    colorType: ck.ColorType.RGBA_8888,
    alphaType: ck.AlphaType.Unpremul,
    colorSpace: ck.ColorSpace.SRGB,
  };
  const pixels = canvas.readPixels(0, 0, info) as Uint8Array | null;
  freeSurface(surface);
  const { first, last } = inkRows(pixels ?? new Uint8Array(), width);
  if (first < 0) return { above: 0, below: 0 };
  const baseline = fontPx + paragraph.getAlphabeticBaseline();
  return { above: Math.max(0, baseline - first), below: Math.max(0, last + 1 - baseline) };
}

export function createInkMeasurer(stage: CkStage, fonts: Fonts) {
  const cache = new Map<string, InkExtent>();
  return (text: string, fontPx: number): InkExtent => {
    const key = `${String(fontPx)}|${text}`;
    const known = cache.get(key);
    if (known !== undefined) return known;
    const run = { text, fontPx, color: '#FFFFFF', shadow: 'none' } as const;
    const paragraph = makeParagraph(stage, fonts, run);
    const ink = scan(stage, paragraph, fontPx);
    paragraph.delete();
    cache.set(key, ink);
    return ink;
  };
}
