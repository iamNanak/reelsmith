import type { Paragraph } from 'canvaskit-wasm';
import type { CaptionShadow, CaptionStroke } from '../domain/caption-paint.js';
import type { TextRun } from '../domain/caption-runs.js';
import { captionShadows, hexColor } from './canvaskit-caption-draw.js';
import type { Fonts } from './canvaskit-font-chain.js';
import type { CkStage } from './canvaskit-runtime.adapter.js';

/**
 * One caption run as a CanvasKit paragraph: filled in its colour or gradient, or as an outline,
 * with its shadow, laid out on one unbroken line.
 */
const WIDE = 100_000;

export interface RunStyle {
  readonly text: string;
  readonly fontPx: number;
  readonly color: string;
  /** Draw this run as an outline (under the fill) instead of filled. */
  readonly stroke?: CaptionStroke | undefined;
  readonly shadow: CaptionShadow;
  /** Fill with this left-to-right gradient instead of `color` (fills only). */
  readonly gradient?: TextRun['gradient'];
  /** Where the paragraph is drawn across: a gradient runs from here (shaders use frame space). */
  readonly x?: number;
}

function addGradient(stage: CkStage, builder: ReturnType<typeof makeBuilder>, run: RunStyle) {
  const { ck } = stage;
  const { from, to, width } = run.gradient ?? { from: run.color, to: run.color, width: 1 };
  const colors = [hexColor(stage, from), hexColor(stage, to)];
  const left = run.x ?? 0;
  const [start, end] = [
    [left, 0],
    [left + width, 0],
  ];
  const shader = ck.Shader.MakeLinearGradient(start, end, colors, null, ck.TileMode.Clamp);
  const fg = new ck.Paint();
  fg.setAntiAlias(true);
  fg.setShader(shader);
  const bg = new ck.Paint();
  bg.setColor(ck.TRANSPARENT);
  builder.builder.pushPaintStyle(builder.textStyle, fg, bg);
  builder.builder.addText(run.text);
  builder.builder.pop();
  shader.delete();
  fg.delete();
  bg.delete();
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

export function makeParagraph(stage: CkStage, fonts: Fonts, run: RunStyle): Paragraph {
  const made = makeBuilder(stage, fonts, run);
  if (run.stroke !== undefined) addStroked(stage, made, run);
  else if (run.gradient !== undefined) addGradient(stage, made, run);
  else made.builder.addText(run.text);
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
