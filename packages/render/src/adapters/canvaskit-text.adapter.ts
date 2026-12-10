import type { Canvas, Paragraph, Typeface, TypefaceFontProvider } from 'canvaskit-wasm';
import type { CaptionPaint } from '../domain/caption-paint.js';
import type { RunWipe, TextRun } from '../domain/caption-runs.js';
import { graphemes } from '../domain/scripts.js';
import type { FontFace } from '../ports/font-provider.port.js';
import type { CaptionText, CueTextRequest, PainterFonts } from '../ports/layer-painter.port.js';
import type { TextMeasurer } from '../ports/text-measurer.port.js';
import { makeParagraph, type RunStyle } from './canvaskit-paragraph.js';
import { drawPlates, drawMoved, runLayers } from './canvaskit-caption-draw.js';
import { createCaptionMetrics } from './canvaskit-caption-metrics.js';
import { createInkMeasurer } from './canvaskit-ink.js';
import {
  faceChain,
  registerBundled,
  registerFaces,
  type FontMatch,
  type Fonts,
  type Registered,
} from './canvaskit-font-chain.js';
import {
  beginLayer,
  readRegion,
  toArrayBuffer,
  type CkStage,
} from './canvaskit-runtime.adapter.js';

/**
 * Caption text with CanvasKit's Paragraph: real shaping (Devanagari conjuncts, emoji ZWJ
 * sequences) with only the style's caption font and the bundled fonts, falling back
 * caption → latin → Devanagari → emoji. Translation runs (the second line) are drawn at their
 * own size, in the translation's own font first when the style gives one.
 */
export { BUNDLED_FAMILIES } from './canvaskit-font-chain.js';
export { ckFontWeight } from './canvaskit-paragraph.js';
/** Joiners and variation selectors need no glyph of their own. */
const NO_GLYPH = new Set(['\u200C', '\u200D', '\uFE0E', '\uFE0F']);
const SPACE = /^\s$/u;

export interface CkText {
  /** The bundled fonts under BUNDLED_FAMILIES, and every named face under its own family. */
  readonly fonts: TypefaceFontProvider;
  /**
   * `family` (any case) as registered, at its registered weight nearest to `weight`, so
   * CanvasKit draws that file rather than faking a weight it lacks. An unregistered family
   * comes back as asked (it falls back to the bundled Noto chain).
   */
  readonly match: (family: string, weight: number) => FontMatch;
  readonly measurer: TextMeasurer;
  measureCueText(request: CueTextRequest): number;
  missingGlyphs(text: string): string[];
  /** The translation's own font chain; only when it has its own font. */
  readonly translation?: CaptionText;
  paint(paint: CaptionPaint): Uint8Array;
  dispose(): void;
}

function covers(typefaces: readonly Typeface[], grapheme: string): boolean {
  return Array.from(grapheme).every(
    (char) =>
      NO_GLYPH.has(char) ||
      SPACE.test(char) ||
      typefaces.some((face) => face.getGlyphIDs(char)[0] !== 0),
  );
}

function createMeasurer(stage: CkStage, fonts: Fonts): Pick<TextMeasurer, 'measure'> {
  const cache = new Map<string, number>();
  const chain = `${fonts.families.join(',')}@${String(fonts.weight ?? '')}`;
  return {
    measure(text, fontPx) {
      const key = `${chain}|${String(fontPx)}|${text}`;
      const known = cache.get(key);
      if (known !== undefined) return known;
      const run = { text, fontPx, color: '#FFFFFF', shadow: 'soft' } as const;
      const paragraph = makeParagraph(stage, fonts, run);
      const width = paragraph.getMaxIntrinsicWidth();
      paragraph.delete();
      cache.set(key, width);
      return width;
    },
  };
}

/** One chain's fonts and where its lines put the baseline (the caption font's ascent). */
interface PaintChain {
  readonly fonts: Fonts;
  readonly ascent: (fontPx: number) => number;
}

/** The chains a paint draws with: the caption chain, and the translation's for its runs. */
interface PaintChains {
  readonly main: PaintChain;
  readonly translation: PaintChain;
}

function chainOf(text: ChainText): PaintChain {
  return { fonts: text.fonts, ascent: (fontPx) => text.measurer.fontMetrics(fontPx).ascent };
}

/**
 * A run's paragraph puts its baseline at the tallest font it used, so a run set only in a
 * fallback font (Devanagari) would sit higher than its neighbours: shift it onto the line's.
 */
function baselineShift(paragraph: Paragraph, chain: PaintChain, fontPx: number): number {
  return chain.ascent(fontPx) - paragraph.getAlphabeticBaseline();
}

/** The run's box left of the wipe's edge, with room for glyph overhang and descenders. */
function wipedRect(stage: CkStage, run: TextRun & { fontPx: number }, wipe: RunWipe) {
  const left = run.x - run.fontPx;
  // A finished wipe covers the last glyph's ink and stroke past the advance width too.
  const right = run.x + (wipe.share >= 1 ? wipe.width + run.fontPx : wipe.share * wipe.width);
  return stage.ck.XYWHRect(left, run.y - run.fontPx, right - left, 4 * run.fontPx);
}

/** A fill run's wipe: the run again in the wipe colour, cut at the wipe's right edge. */
function drawWipe(
  stage: CkStage,
  canvas: Canvas,
  layer: { run: RunStyle & TextRun; fonts: Fonts; dy: number },
) {
  const { run, fonts, dy } = layer;
  const { wipe } = run;
  if (wipe === undefined || wipe.share <= 0 || run.stroke !== undefined) return;
  const over = { ...run, color: wipe.color, shadow: 'none' as const, gradient: undefined };
  const paragraph = makeParagraph(stage, fonts, over);
  canvas.save();
  canvas.clipRect(wipedRect(stage, run, wipe), stage.ck.ClipOp.Intersect, true);
  canvas.drawParagraph(paragraph, run.x, run.y + dy);
  canvas.restore();
  paragraph.delete();
}

/** A bare wipe's stroke layer skips the wiped part, so text on the bar has no outline. */
function clipBare(stage: CkStage, canvas: Canvas, run: RunStyle & TextRun): boolean {
  const { wipe } = run;
  if (wipe?.bare !== true || wipe.share <= 0 || run.stroke === undefined) return false;
  canvas.save();
  canvas.clipRect(wipedRect(stage, run, wipe), stage.ck.ClipOp.Difference, true);
  return true;
}

function drawRuns(
  stage: CkStage,
  canvas: Canvas,
  context: { chains: PaintChains; paint: CaptionPaint },
) {
  const { chains, paint } = context;
  for (const { run, shadow } of runLayers(paint)) {
    // Only translation runs carry a size: they use the translation chain at that size.
    const chain = run.fontPx === undefined ? chains.main : chains.translation;
    const { fonts } = chain;
    const fontPx = run.fontPx ?? paint.fontPx;
    const styled = { ...run, fontPx, shadow };
    const paragraph = makeParagraph(stage, fonts, styled);
    const dy = baselineShift(paragraph, chain, fontPx);
    drawMoved({ stage, canvas }, run, () => {
      const clipped = clipBare(stage, canvas, styled);
      canvas.drawParagraph(paragraph, run.x, run.y + dy);
      if (clipped) canvas.restore();
      drawWipe(stage, canvas, { run: styled, fonts, dy });
    });
    paragraph.delete();
  }
}

/**
 * Measures cue text in one Lottie font with no fallback, as Skottie draws it: each font name
 * is registered once as its own family. Cached by font name, size and text.
 */
function createCueMeasurer(stage: CkStage) {
  const provider = stage.ck.TypefaceFontProvider.Make();
  const families = new Set<string>();
  const cache = new Map<string, number>();
  return {
    measure({ text, sizePx, font }: CueTextRequest): number {
      const family = `RS Cue ${font.name}`;
      const key = `${family}|${String(sizePx)}|${text}`;
      const known = cache.get(key);
      if (known !== undefined) return known;
      if (!families.has(family)) provider.registerFont(toArrayBuffer(font.bytes), family);
      families.add(family);
      const run = { text, fontPx: sizePx, color: '#FFFFFF', shadow: 'none' } as const;
      const paragraph = makeParagraph(stage, { provider, families: [family] }, run);
      const width = paragraph.getMaxIntrinsicWidth();
      paragraph.delete();
      cache.set(key, width);
      return width;
    },
    dispose: () => {
      provider.delete();
    },
  };
}

/** One caption chain's measuring, coverage and metrics, with `face` first. */
interface ChainText extends CaptionText {
  readonly fonts: Fonts;
  dispose(): void;
}

function chainText(stage: CkStage, base: Registered, face: FontFace | undefined): ChainText {
  const chain = faceChain(stage, base, face);
  const own = chain.typeface === undefined ? [] : [chain.typeface];
  const typefaces = [...own, ...base.typefaces];
  const metrics = createCaptionMetrics(stage, {
    bytes: face?.bytes ?? base.latinBytes,
    paragraph: (text, fontPx) =>
      makeParagraph(stage, chain.fonts, { text, fontPx, color: '#FFFFFF', shadow: 'none' }),
  });
  return {
    fonts: chain.fonts,
    measurer: {
      ...createMeasurer(stage, chain.fonts),
      fontMetrics: (fontPx) => metrics.at(fontPx),
      inkExtent: createInkMeasurer(stage, chain.fonts),
    },
    missingGlyphs: (text) => [...new Set(graphemes(text).filter((g) => !covers(typefaces, g)))],
    dispose() {
      own.forEach((typeface) => {
        typeface.delete();
      });
      metrics.dispose();
    },
  };
}

export function createCkText(
  stage: CkStage,
  fonts: PainterFonts,
  faces: readonly FontFace[] = [],
): CkText {
  const bundled = registerBundled(stage, fonts.bundled);
  const latinBytes = fonts.bundled.find((font) => font.role === 'latin')?.bytes;
  const base = { ...bundled, latinBytes, named: registerFaces(bundled.provider, faces) };
  const main = chainText(stage, base, fonts.caption);
  const second =
    fonts.translation === undefined ? undefined : chainText(stage, base, fonts.translation);
  const chains = { main: chainOf(main), translation: chainOf(second ?? main) };
  const cue = createCueMeasurer(stage);
  return {
    fonts: bundled.provider,
    match: base.named.match,
    measurer: main.measurer,
    measureCueText: (request) => cue.measure(request),
    missingGlyphs: (text) => main.missingGlyphs(text),
    ...(second === undefined ? {} : { translation: second }),
    paint(paint) {
      const canvas = beginLayer(stage, paint.box);
      drawPlates(stage, canvas, paint.plates);
      drawRuns(stage, canvas, { chains, paint });
      canvas.restore();
      return readRegion(stage, canvas, paint.box);
    },
    dispose() {
      main.dispose();
      second?.dispose();
      bundled.typefaces.forEach((face) => {
        face.delete();
      });
      bundled.provider.delete();
      cue.dispose();
    },
  };
}
