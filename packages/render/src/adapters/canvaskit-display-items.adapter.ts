import type { Canvas, Paint, Paragraph, Path, TypefaceFontProvider } from 'canvaskit-wasm';
import { resolveColor, type Rgba } from '../domain/display-color.js';
import type { Rect } from '../domain/geometry.js';
import { containRect } from '../domain/contain-rect.js';
import { coverSource } from '../domain/image-cover.js';
import type { ImageSource } from '../ports/display-list-painter.port.js';
import type {
  DisplayColor,
  DisplayFont,
  DisplayImage,
  DisplayItem,
  DisplayPath,
  DisplayRect,
  DisplayText,
  Theme,
} from '../ports/visual-frames.port.js';
import { BUNDLED_FAMILIES, ckFontWeight } from './canvaskit-text.adapter.js';
import type { CkStage } from './canvaskit-runtime.adapter.js';
import { textHighlights } from './canvaskit-text-highlights.adapter.js';
import { gradientPaint, roundedClip, withTransform } from './canvaskit-item-effects.adapter.js';

/**
 * One display-list item made ready to draw with CanvasKit: its bounds (for the layer region)
 * and a draw call. Each kind has its own small builder; `buildDrawable` picks it by `kind`.
 */
export interface Drawable {
  readonly bounds: Rect;
  draw(canvas: Canvas): void;
  dispose(): void;
}

/** A requested family and weight → the registered family and the weight it has (CkText.match). */
export type FontMatcher = (
  family: string,
  weight: number,
) => { readonly family: string; readonly weight: number };

export interface ItemContext {
  readonly stage: CkStage;
  readonly fonts: TypefaceFontProvider;
  /** Without it the request goes to CanvasKit as is. */
  readonly match?: FontMatcher;
  readonly theme: Theme;
  readonly images: ImageSource;
  /** Image refs the ImageSource did not know. */
  readonly missingImages: string[];
}

const WIDE = 100_000;

function makePaint(ctx: ItemContext, color: DisplayColor, opacity?: number): Paint | undefined {
  const rgba = resolveColor(color, ctx.theme.colors, opacity);
  if (rgba === undefined) return undefined;
  const paint = new ctx.stage.ck.Paint();
  paint.setAntiAlias(true);
  paint.setColor(ctx.stage.ck.Color(rgba[0], rgba[1], rgba[2], rgba[3] / 255));
  return paint;
}

function rectDrawable(ctx: ItemContext, item: DisplayRect): Drawable | undefined {
  const paint =
    (item.gradient === undefined ? undefined : gradientPaint(ctx, item, item.gradient)) ??
    makePaint(ctx, item.fill, item.opacity);
  if (paint === undefined) return undefined;
  const { ck } = ctx.stage;
  const rect = ck.XYWHRect(item.x, item.y, item.width, item.height);
  const radius = item.radius ?? 0;
  return {
    bounds: { x: item.x, y: item.y, width: item.width, height: item.height },
    draw: (canvas) => {
      if (radius > 0) canvas.drawRRect(ck.RRectXY(rect, radius, radius), paint);
      else canvas.drawRect(rect, paint);
    },
    dispose: () => {
      paint.delete();
    },
  };
}

function strokePaint(ctx: ItemContext, item: DisplayPath): Paint | undefined {
  if (item.stroke === undefined) return undefined;
  const paint = makePaint(ctx, item.stroke.color, item.opacity);
  if (paint === undefined) return undefined;
  const { ck } = ctx.stage;
  const caps = { butt: ck.StrokeCap.Butt, round: ck.StrokeCap.Round, square: ck.StrokeCap.Square };
  paint.setStyle(ck.PaintStyle.Stroke);
  paint.setStrokeWidth(item.stroke.widthPx);
  paint.setStrokeCap(caps[item.stroke.cap ?? 'butt']);
  const joins = {
    miter: ck.StrokeJoin.Miter,
    round: ck.StrokeJoin.Round,
    bevel: ck.StrokeJoin.Bevel,
  };
  if (item.stroke.join !== undefined) paint.setStrokeJoin(joins[item.stroke.join]);
  return paint;
}

function trimmed(ctx: ItemContext, item: DisplayPath): Path | undefined {
  const path = ctx.stage.ck.Path.MakeFromSVGString(item.d) ?? undefined;
  if (path === undefined || item.trim === undefined) return path;
  const start = Math.min(1, Math.max(0, item.trim.start));
  const end = Math.min(1, Math.max(0, item.trim.end));
  const part = end > start ? (path.makeTrimmed(start, end, false) ?? undefined) : undefined;
  path.delete();
  return part;
}

function pathDrawable(ctx: ItemContext, item: DisplayPath): Drawable | undefined {
  const path = trimmed(ctx, item);
  if (path === undefined) return undefined;
  const fill = item.fill === undefined ? undefined : makePaint(ctx, item.fill, item.opacity);
  const stroke = strokePaint(ctx, item);
  const [left = 0, top = 0, right = 0, bottom = 0] = path.computeTightBounds();
  const pad = (item.stroke?.widthPx ?? 0) / 2 + 1;
  return {
    bounds: {
      x: left - pad,
      y: top - pad,
      width: right - left + 2 * pad,
      height: bottom - top + 2 * pad,
    },
    draw: (canvas) => {
      if (fill !== undefined) canvas.drawPath(path, fill);
      if (stroke !== undefined) canvas.drawPath(path, stroke);
    },
    dispose: () => {
      path.delete();
      fill?.delete();
      stroke?.delete();
    },
  };
}

/** The fonts a display text is shaped with: the requested family, then the bundled chain. */
export type TextFonts = Pick<ItemContext, 'stage' | 'fonts' | 'match'>;

/**
 * One line of display text as CanvasKit shapes it, laid out on one line: `font.family` (as
 * matched) first, then the bundled Latin → Devanagari → emoji fallbacks. Drawing and measuring
 * both build it here, so a measured width is the drawn width.
 */
export function textParagraph(
  ctx: TextFonts,
  run: { readonly text: string; readonly font: DisplayFont; readonly rgba: Rgba },
): Paragraph {
  const { ck } = ctx.stage;
  const { rgba } = run;
  const font = ctx.match?.(run.font.family, run.font.weight) ?? run.font;
  const textStyle = {
    color: ck.Color(rgba[0], rgba[1], rgba[2], rgba[3] / 255),
    fontFamilies: [font.family, ...BUNDLED_FAMILIES],
    fontSize: run.font.sizePx,
    fontStyle: { weight: ckFontWeight(ck, font.weight) },
  };
  const builder = ck.ParagraphBuilder.MakeFromFontProvider(
    new ck.ParagraphStyle({ textStyle }),
    ctx.fonts,
  );
  builder.addText(run.text);
  const paragraph = builder.build();
  builder.delete();
  paragraph.layout(WIDE);
  return paragraph;
}

function textDrawable(ctx: ItemContext, item: DisplayText): Drawable | undefined {
  const rgba = resolveColor(item.color, ctx.theme.colors, item.opacity);
  if (rgba === undefined || item.text.length === 0) return undefined;
  const paragraph = textParagraph(ctx, { text: item.text, font: item.font, rgba });
  const width = paragraph.getMaxIntrinsicWidth();
  const shift = { left: 0, center: width / 2, right: width }[item.align];
  const bounds = { x: item.x - shift, y: item.y, width, height: paragraph.getHeight() };
  const marks = textHighlights(ctx.stage, { ...item, theme: ctx.theme, paragraph });
  // Marker boxes reach a little past the glyphs, so the layer region grows with them.
  const pad = marks === undefined ? 0 : item.font.sizePx * 0.15;
  return {
    bounds: { ...bounds, x: bounds.x - pad, width: bounds.width + 2 * pad },
    draw: (canvas) => {
      marks?.draw(canvas, bounds);
      canvas.drawParagraph(paragraph, bounds.x, bounds.y);
    },
    dispose: () => {
      marks?.dispose();
      paragraph.delete();
    },
  };
}

function imageDrawable(ctx: ItemContext, item: DisplayImage): Drawable | undefined {
  const pixels = ctx.images.image(item.ref);
  if (pixels === undefined) {
    ctx.missingImages.push(item.ref);
    return undefined;
  }
  const { ck } = ctx.stage;
  const info = {
    width: pixels.width,
    height: pixels.height,
    colorType: ck.ColorType.RGBA_8888,
    alphaType: ck.AlphaType.Unpremul,
    colorSpace: ck.ColorSpace.SRGB,
  };
  const image = ck.MakeImage(info, pixels.data, pixels.width * 4);
  if (image === null) return undefined;
  const paint = new ck.Paint();
  paint.setAlphaf(Math.min(1, Math.max(0, item.opacity ?? 1)));
  const crop = coverSource(pixels, item, item.cover);
  const src = ck.XYWHRect(crop.x, crop.y, crop.width, crop.height);
  const bounds = { x: item.x, y: item.y, width: item.width, height: item.height };
  const contained = item.fit === 'contain' && item.cover === undefined;
  const target = contained ? containRect(pixels, bounds) : bounds;
  return {
    bounds,
    draw: (canvas) => {
      // Mitchell cubic: a slow Ken Burns move stays sharp and never shimmers frame to frame.
      const dest = ck.XYWHRect(target.x, target.y, target.width, target.height);
      canvas.save();
      if (item.radius !== undefined && item.radius > 0)
        roundedClip(canvas, ck, { rect: dest, radius: item.radius });
      canvas.drawImageRectCubic(image, src, dest, 1 / 3, 1 / 3, paint);
      canvas.restore();
    },
    dispose: () => {
      image.delete();
      paint.delete();
    },
  };
}

function baseDrawable(ctx: ItemContext, item: DisplayItem): Drawable | undefined {
  switch (item.kind) {
    case 'rect':
      return rectDrawable(ctx, item);
    case 'path':
      return pathDrawable(ctx, item);
    case 'text':
      return textDrawable(ctx, item);
    case 'image':
      return imageDrawable(ctx, item);
  }
}

/** The item as a drawable, moved and scaled by its transform (none draws nothing at scale 0). */
export function buildDrawable(ctx: ItemContext, item: DisplayItem): Drawable | undefined {
  const drawable = baseDrawable(ctx, item);
  if (drawable === undefined || item.transform === undefined) return drawable;
  const moved = withTransform(drawable, item.transform);
  if (moved === undefined) drawable.dispose();
  return moved;
}
