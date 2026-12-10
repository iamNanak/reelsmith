/**
 * Measures shaped text with the style's caption font and the bundled fallback fonts. The engine
 * adapter shapes with real fonts; tests use a fake. Width in pixels at `fontPx`.
 */
export interface TextMeasurer {
  measure(text: string, fontPx: number): number;
  /** The caption font's vertical metrics at `fontPx`, read once per size, never per glyph. */
  fontMetrics(fontPx: number): CaptionFontMetrics;
  /** The shaped ink of `text` around its baseline; absent where no real fonts are shaped. */
  inkExtent?(text: string, fontPx: number): InkExtent;
}

/** In pixels from the baseline, both positive. */
export interface InkExtent {
  readonly above: number;
  readonly below: number;
}

/** In pixels, all positive. */
export interface CaptionFontMetrics {
  /** From a line's top to its baseline, as the painter lays the line out. */
  readonly ascent: number;
  /** Baseline to the top of the capitals. */
  readonly capHeight: number;
  /** Baseline to the bottom of the descenders. */
  readonly descent: number;
}
