import type { Paragraph, Typeface } from 'canvaskit-wasm';
import { readCapHeight } from '../domain/sfnt-face.js';
import type { CaptionFontMetrics } from '../ports/text-measurer.port.js';
import { toArrayBuffer, type CkStage } from './canvaskit-runtime.adapter.js';

/**
 * The caption font's vertical metrics, which size the box treatment's plates. Read once per
 * font size from fixed probes, never from a caption's own glyphs, so every line of a page gets
 * the same plate whatever script it is in.
 */
const CAP_PROBE = 'H';
const DESCENDER_PROBE = 'gjpqy';
/** Used only when the caption font cannot be read as a typeface. */
const FALLBACK_CAP_SHARE = 0.7;

export interface CaptionMetricsSource {
  /** The caption font file: the style's, else the bundled Latin face. */
  readonly bytes: Uint8Array | undefined;
  /** A one-line paragraph of `text` at `fontPx`, built as caption runs are. */
  readonly paragraph: (text: string, fontPx: number) => Paragraph;
}

interface GlyphExtents {
  readonly capHeight: number | undefined;
  readonly descent: number | undefined;
}

/** Bounds of the probe glyphs the font has (glyph 0 is "missing"), as [l, t, r, b] each. */
function probeBounds(stage: CkStage, typeface: Typeface, fontPx: number): GlyphExtents {
  const font = new stage.ck.Font(typeface, fontPx);
  const bounds = (text: string) => {
    const ids = Array.from(font.getGlyphIDs(text)).filter((id) => id !== 0);
    return ids.length === 0 ? undefined : Array.from(font.getGlyphBounds(ids));
  };
  const cap = bounds(CAP_PROBE);
  const low = bounds(DESCENDER_PROBE);
  font.delete();
  const bottoms = (low ?? []).filter((_, index) => index % 4 === 3);
  return {
    capHeight: cap === undefined ? undefined : -(cap[1] ?? 0),
    descent: bottoms.length === 0 ? undefined : Math.max(0, ...bottoms),
  };
}

export function createCaptionMetrics(stage: CkStage, source: CaptionMetricsSource) {
  const { bytes } = source;
  const typeface =
    bytes === undefined ? null : stage.ck.Typeface.MakeTypefaceFromData(toArrayBuffer(bytes));
  const capShare = bytes === undefined ? undefined : readCapHeight(bytes);
  const cache = new Map<number, CaptionFontMetrics>();
  const read = (fontPx: number): CaptionFontMetrics => {
    const paragraph = source.paragraph(CAP_PROBE, fontPx);
    const ascent = paragraph.getAlphabeticBaseline();
    const lineDescent = paragraph.getLineMetrics()[0]?.descent ?? 0;
    paragraph.delete();
    const glyphs = typeface === null ? undefined : probeBounds(stage, typeface, fontPx);
    const capHeight = capShare === undefined ? glyphs?.capHeight : capShare * fontPx;
    return {
      ascent,
      capHeight: capHeight ?? FALLBACK_CAP_SHARE * fontPx,
      descent: glyphs?.descent ?? lineDescent,
    };
  };
  return {
    at(fontPx: number): CaptionFontMetrics {
      const known = cache.get(fontPx) ?? read(fontPx);
      cache.set(fontPx, known);
      return known;
    },
    dispose(): void {
      typeface?.delete();
    },
  };
}
