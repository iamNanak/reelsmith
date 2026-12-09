import { planCueFonts, type CueFontSource } from '../domain/lottie-fonts.js';
import type { MeasureCueText } from '../domain/text-fit.js';
import type { BundledFont, FontRole } from '../ports/font-provider.port.js';
import type { LayerPainter } from '../ports/layer-painter.port.js';

/** The font files a cue may use: the bundled ones and the style's own, by file name. */
export interface FontFiles {
  readonly bundled: readonly BundledFont[];
  readonly style: ReadonlyMap<string, Uint8Array>;
}

function fontBytes(source: CueFontSource, files: FontFiles): Uint8Array | undefined {
  const role: FontRole = source.from === 'bundled' ? source.role : 'latin';
  const bundled = files.bundled.find((font) => font.role === role)?.bytes;
  return source.from === 'style' ? (files.style.get(source.name) ?? bundled) : bundled;
}

/** A filled Lottie with its slot fonts chosen (lottie-fonts.ts) and the bytes of each fName. */
export interface PlannedCueFonts {
  readonly lottie: unknown;
  readonly fonts: Record<string, Uint8Array>;
}

export function planFontsFor(lottie: unknown, files: FontFiles): PlannedCueFonts {
  const plan = planCueFonts(lottie, new Set(files.style.keys()));
  const fonts: Record<string, Uint8Array> = {};
  for (const [name, source] of Object.entries(plan.fonts)) {
    const bytes = fontBytes(source, files);
    if (bytes !== undefined) fonts[name] = bytes;
  }
  return { lottie: plan.lottie, fonts };
}

/** Measures with the exact font file Skottie will use; 0 for a font it has no bytes for. */
export function cueMeasurer(
  painter: Pick<LayerPainter, 'measureCueText'>,
  fonts: Readonly<Record<string, Uint8Array>>,
): MeasureCueText {
  return ({ text, fontName, sizePx }) => {
    const bytes = fonts[fontName];
    if (bytes === undefined) return 0;
    return painter.measureCueText({ text, sizePx, font: { name: fontName, bytes } });
  };
}
