import type { Canvas, Paragraph, Typeface, TypefaceFontProvider } from 'canvaskit-wasm';
import type { CaptionPaint, CaptionShadow, CaptionStroke } from '../domain/caption-paint.js';
import { nearestWeight } from '../domain/font-catalog.js';
import { graphemes } from '../domain/scripts.js';
import type { BundledFont, FontFace } from '../ports/font-provider.port.js';
import type { CueTextRequest, PainterFonts } from '../ports/layer-painter.port.js';
import type { TextMeasurer } from '../ports/text-measurer.port.js';
import { captionShadows, drawPlates, hexColor } from './canvaskit-caption-draw.js';
import { createCaptionMetrics } from './canvaskit-caption-metrics.js';
import {
  beginLayer,
  readRegion,
  toArrayBuffer,
  type CkStage,
} from './canvaskit-runtime.adapter.js';

/**
 * Caption text with CanvasKit's Paragraph: real shaping (Devanagari conjuncts, emoji ZWJ
 * sequences) with only the style's caption font and the bundled fonts, falling back
 * caption → latin → Devanagari → emoji.
 */
const FAMILIES = ['RS Latin', 'RS Devanagari', 'RS Emoji'];
/** The bundled fallback chain, for other text painters that share this font provider. */
export const BUNDLED_FAMILIES: readonly string[] = FAMILIES;
const FAMILY_OF = { latin: 'RS Latin', devanagari: 'RS Devanagari', emoji: 'RS Emoji' } as const;
/** Joiners and variation selectors need no glyph of their own. */
const NO_GLYPH = new Set(['\u200C', '\u200D', '\uFE0E', '\uFE0F']);
const SPACE = /^\s$/u;
const WIDE = 100_000;

interface FontMatch {
  readonly family: string;
  readonly weight: number;
}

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
  paint(paint: CaptionPaint): Uint8Array;
  dispose(): void;
}

interface Fonts {
  readonly provider: TypefaceFontProvider;
  readonly families: readonly string[];
  /** The caption face's weight; absent for the bundled chain (each family has one face). */
  readonly weight?: number;
}

interface RunStyle {
  readonly text: string;
  readonly fontPx: number;
  readonly color: string;
  /** Draw this run as an outline (under the fill) instead of filled. */
  readonly stroke?: CaptionStroke | undefined;
  readonly shadow: CaptionShadow;
}

function addStroked(stage: CkStage, builder: ReturnType<typeof makeBuilder>, run: RunStyle) {
  const { ck } = stage;
  const fg = new ck.Paint();
  fg.setStyle(ck.PaintStyle.Stroke);
  // The outline is centred on the glyph edge; the fill on top hides the inner half.
  fg.setStrokeWidth(2 * (run.stroke?.widthPx ?? 0));
  fg.setStrokeJoin(ck.StrokeJoin.Round);
  fg.setAntiAlias(true);
  fg.setColor(hexColor(stage, run.stroke?.color ?? '#000000'));
  const bg = new ck.Paint();
  bg.setColor(ck.TRANSPARENT);
  builder.builder.pushPaintStyle(builder.textStyle, fg, bg);
  builder.builder.addText(run.text);
  builder.builder.pop();
  fg.delete();
  bg.delete();
}

function makeBuilder(stage: CkStage, fonts: Fonts, run: RunStyle) {
  const { ck } = stage;
  const textStyle = new ck.TextStyle({
    color: hexColor(stage, run.color),
    fontFamilies: [...fonts.families],
    ...(fonts.weight === undefined
      ? {}
      : { fontStyle: { weight: ckFontWeight(ck, fonts.weight) } }),
    fontSize: run.fontPx,
    shadows: captionShadows(stage, run.shadow),
  });
  const builder = ck.ParagraphBuilder.MakeFromFontProvider(
    new ck.ParagraphStyle({ textStyle }),
    fonts.provider,
  );
  return { builder, textStyle };
}

function makeParagraph(stage: CkStage, fonts: Fonts, run: RunStyle): Paragraph {
  const made = makeBuilder(stage, fonts, run);
  if (run.stroke === undefined) made.builder.addText(run.text);
  else addStroked(stage, made, run);
  const paragraph = made.builder.build();
  made.builder.delete();
  paragraph.layout(WIDE);
  return paragraph;
}

/** A CSS-style weight (100–900) as CanvasKit's FontWeight, for paragraph text styles. */
export function ckFontWeight(ck: CkStage['ck'], weight: number) {
  const w = ck.FontWeight;
  const scale = [
    w.Thin,
    w.ExtraLight,
    w.Light,
    w.Normal,
    w.Medium,
    w.SemiBold,
    w.Bold,
    w.ExtraBold,
    w.Black,
  ];
  const index = Math.min(scale.length - 1, Math.max(0, Math.round(weight / 100) - 1));
  return scale[index] ?? w.Bold;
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

function drawRuns(stage: CkStage, canvas: Canvas, context: { fonts: Fonts; paint: CaptionPaint }) {
  const { fonts, paint } = context;
  const { stroke, fontPx } = paint;
  // All outlines first, so one word's outline never covers its neighbour's fill.
  const outlines = stroke === undefined ? [] : paint.runs.map((run) => ({ ...run, stroke }));
  const fills = paint.runs.map((run) => ({ ...run, stroke: undefined }));
  for (const run of [...outlines, ...fills]) {
    // The shadow goes on the lowest layer only, so it is never drawn twice.
    const lowest = stroke === undefined || run.stroke !== undefined;
    const shadow = lowest ? paint.shadow : 'none';
    const paragraph = makeParagraph(stage, fonts, { ...run, fontPx, shadow });
    canvas.drawParagraph(paragraph, run.x, run.y);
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

/** Registers each named face under its family and returns how to match a request to them. */
function registerFaces(provider: TypefaceFontProvider, faces: readonly FontFace[]) {
  const families = new Map<string, { family: string; weights: number[] }>();
  for (const face of faces) {
    provider.registerFont(toArrayBuffer(face.bytes), face.family);
    const key = face.family.toLowerCase();
    const known = families.get(key) ?? { family: face.family, weights: [] };
    families.set(key, { family: known.family, weights: [...known.weights, face.weight] });
  }
  const match = (family: string, weight: number): FontMatch => {
    const known = families.get(family.toLowerCase());
    if (known === undefined) return { family, weight };
    return { family: known.family, weight: nearestWeight(known.weights, weight) };
  };
  return { match, has: (family: string) => families.has(family.toLowerCase()) };
}

/** The bundled fonts under BUNDLED_FAMILIES, plus the typefaces used to check glyph coverage. */
function registerBundled(stage: CkStage, fonts: readonly BundledFont[]) {
  const provider = stage.ck.TypefaceFontProvider.Make();
  const typefaces: Typeface[] = [];
  for (const font of fonts) {
    provider.registerFont(toArrayBuffer(font.bytes), FAMILY_OF[font.role]);
    const face = stage.ck.Typeface.MakeTypefaceFromData(toArrayBuffer(font.bytes));
    if (face !== null) typefaces.push(face);
  }
  return { provider, typefaces };
}

/**
 * The caption family chain: the style's caption face first (found through the same family
 * lookup as every named face, registered under its own name if the lookup lacks it), then
 * the bundled Noto chain. Never system fonts.
 */
function captionChain(
  stage: CkStage,
  base: ReturnType<typeof registerBundled> & { named: ReturnType<typeof registerFaces> },
  caption: FontFace | undefined,
): Fonts {
  if (caption === undefined) return { provider: base.provider, families: FAMILIES };
  const face = stage.ck.Typeface.MakeTypefaceFromData(toArrayBuffer(caption.bytes));
  if (face !== null) base.typefaces.unshift(face);
  if (!base.named.has(caption.family)) {
    // Not among the named faces: its own family with one face, so no weight to pick.
    base.provider.registerFont(toArrayBuffer(caption.bytes), caption.family);
    return { provider: base.provider, families: [caption.family, ...FAMILIES] };
  }
  const resolved = base.named.match(caption.family, caption.weight);
  const families = [resolved.family, ...FAMILIES];
  return { provider: base.provider, families, weight: resolved.weight };
}

export function createCkText(
  stage: CkStage,
  fonts: PainterFonts,
  faces: readonly FontFace[] = [],
): CkText {
  const base = registerBundled(stage, fonts.bundled);
  const named = registerFaces(base.provider, faces);
  const chain = captionChain(stage, { ...base, named }, fonts.caption);
  const { typefaces } = base;
  const cue = createCueMeasurer(stage);
  const metrics = createCaptionMetrics(stage, {
    bytes: fonts.caption?.bytes ?? fonts.bundled.find((font) => font.role === 'latin')?.bytes,
    paragraph: (text, fontPx) =>
      makeParagraph(stage, chain, { text, fontPx, color: '#FFFFFF', shadow: 'none' }),
  });
  return {
    fonts: chain.provider,
    match: named.match,
    measurer: { ...createMeasurer(stage, chain), fontMetrics: (fontPx) => metrics.at(fontPx) },
    measureCueText: (request) => cue.measure(request),
    missingGlyphs: (text) => [...new Set(graphemes(text).filter((g) => !covers(typefaces, g)))],
    paint(paint) {
      const canvas = beginLayer(stage, paint.box);
      drawPlates(stage, canvas, paint.plates);
      drawRuns(stage, canvas, { fonts: chain, paint });
      canvas.restore();
      return readRegion(stage, canvas, paint.box);
    },
    dispose() {
      typefaces.forEach((face) => {
        face.delete();
      });
      chain.provider.delete();
      cue.dispose();
      metrics.dispose();
    },
  };
}
