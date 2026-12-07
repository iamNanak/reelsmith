import type { Paragraph, Typeface, TypefaceFontProvider } from 'canvaskit-wasm';
import type { CaptionPaint } from '../domain/caption-paint.js';
import { graphemes } from '../domain/scripts.js';
import type { BundledFont } from '../ports/font-provider.port.js';
import type { TextMeasurer } from '../ports/text-measurer.port.js';
import {
  beginLayer,
  readRegion,
  toArrayBuffer,
  type CkStage,
} from './canvaskit-runtime.adapter.js';

/**
 * Caption text with CanvasKit's Paragraph: real shaping (Devanagari conjuncts, emoji ZWJ
 * sequences) with only the bundled fonts, falling back latin → Devanagari → emoji.
 */
const FAMILIES = ['RS Latin', 'RS Devanagari', 'RS Emoji'];
/** The bundled fallback chain, for other text painters that share this font provider. */
export const BUNDLED_FAMILIES: readonly string[] = FAMILIES;
const FAMILY_OF = { latin: 'RS Latin', devanagari: 'RS Devanagari', emoji: 'RS Emoji' } as const;
/** Joiners and variation selectors need no glyph of their own. */
const NO_GLYPH = new Set(['\u200C', '\u200D', '\uFE0E', '\uFE0F']);
const SPACE = /^\s$/u;
const WIDE = 100_000;

export interface CkText {
  /** The bundled fonts, registered under BUNDLED_FAMILIES. */
  readonly fonts: TypefaceFontProvider;
  readonly measurer: TextMeasurer;
  missingGlyphs(text: string): string[];
  paint(paint: CaptionPaint): Uint8Array;
  dispose(): void;
}

function hexColor(stage: CkStage, hex: string) {
  const value = Number.parseInt(hex.slice(1), 16);
  return stage.ck.Color((value >> 16) & 255, (value >> 8) & 255, value & 255, 1);
}

function makeParagraph(
  stage: CkStage,
  provider: TypefaceFontProvider,
  run: { text: string; fontPx: number; color: string },
): Paragraph {
  const { ck } = stage;
  const shadow = { color: ck.Color(0, 0, 0, 0.6), offset: [0, 4], blurRadius: 10 };
  const textStyle = {
    color: hexColor(stage, run.color),
    fontFamilies: FAMILIES,
    fontSize: run.fontPx,
    shadows: [shadow],
  };
  const builder = ck.ParagraphBuilder.MakeFromFontProvider(
    new ck.ParagraphStyle({ textStyle }),
    provider,
  );
  builder.addText(run.text);
  const paragraph = builder.build();
  builder.delete();
  paragraph.layout(WIDE);
  return paragraph;
}

function covers(typefaces: readonly Typeface[], grapheme: string): boolean {
  return Array.from(grapheme).every(
    (char) =>
      NO_GLYPH.has(char) ||
      SPACE.test(char) ||
      typefaces.some((face) => face.getGlyphIDs(char)[0] !== 0),
  );
}

function createMeasurer(stage: CkStage, provider: TypefaceFontProvider): TextMeasurer {
  const cache = new Map<string, number>();
  return {
    measure(text, fontPx) {
      const key = `${String(fontPx)}|${text}`;
      const known = cache.get(key);
      if (known !== undefined) return known;
      const paragraph = makeParagraph(stage, provider, { text, fontPx, color: '#FFFFFF' });
      const width = paragraph.getMaxIntrinsicWidth();
      paragraph.delete();
      cache.set(key, width);
      return width;
    },
  };
}

export function createCkText(stage: CkStage, fonts: readonly BundledFont[]): CkText {
  const provider = stage.ck.TypefaceFontProvider.Make();
  const typefaces: Typeface[] = [];
  for (const font of fonts) {
    provider.registerFont(toArrayBuffer(font.bytes), FAMILY_OF[font.role]);
    const face = stage.ck.Typeface.MakeTypefaceFromData(toArrayBuffer(font.bytes));
    if (face !== null) typefaces.push(face);
  }
  return {
    fonts: provider,
    measurer: createMeasurer(stage, provider),
    missingGlyphs: (text) => [...new Set(graphemes(text).filter((g) => !covers(typefaces, g)))],
    paint(paint) {
      const canvas = beginLayer(stage, paint.box);
      for (const run of paint.runs) {
        const paragraph = makeParagraph(stage, provider, { ...run, fontPx: paint.fontPx });
        canvas.drawParagraph(paragraph, run.x, run.y);
        paragraph.delete();
      }
      canvas.restore();
      return readRegion(stage, canvas, paint.box);
    },
    dispose() {
      typefaces.forEach((face) => {
        face.delete();
      });
      provider.delete();
    },
  };
}
