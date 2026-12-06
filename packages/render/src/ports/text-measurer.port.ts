/**
 * Measures shaped text with the style's caption font and the bundled fallback fonts. The engine
 * adapter shapes with real fonts; tests use a fake. Width in pixels at `fontPx`.
 */
export interface TextMeasurer {
  measure(text: string, fontPx: number): number;
}
