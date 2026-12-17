import type { Canvas, CanvasKit, Paint, Rect as CkRect } from 'canvaskit-wasm';
import { resolveColor } from '../domain/display-color.js';
import type { Rect } from '../domain/geometry.js';
import type { ItemTransform, RectGradient } from '../ports/visual-frames.port.js';
import type { Theme } from '../ports/visual-frames.port.js';
import type { CkStage } from './canvaskit-runtime.adapter.js';

/** The parts of a Drawable these helpers need (kept structural so this file stands alone). */
interface Drawn {
  readonly bounds: Rect;
  draw(canvas: Canvas): void;
  dispose(): void;
}

/** Where `box` lands under `t`: the same maths as viz's transformBox. */
function transformedBounds(box: Rect, t: ItemTransform): Rect {
  const scale = Math.max(0, t.scale);
  return {
    x: t.originX + (box.x - t.originX) * scale + (t.dx ?? 0),
    y: t.originY + (box.y - t.originY) * scale + (t.dy ?? 0),
    width: box.width * scale,
    height: box.height * scale,
  };
}

/**
 * The drawable drawn under `t`: translate(dx, dy), then scale about the origin. A scale of 0
 * or less draws nothing, so it returns undefined (the caller disposes the original).
 */
export function withTransform(drawable: Drawn, t: ItemTransform): Drawn | undefined {
  if (!(t.scale > 0)) return undefined;
  return {
    bounds: transformedBounds(drawable.bounds, t),
    draw: (canvas) => {
      canvas.save();
      canvas.translate(t.dx ?? 0, t.dy ?? 0);
      canvas.translate(t.originX, t.originY);
      canvas.scale(t.scale, t.scale);
      canvas.translate(-t.originX, -t.originY);
      drawable.draw(canvas);
      canvas.restore();
    },
    dispose: () => {
      drawable.dispose();
    },
  };
}

/** Clips the canvas to `rect` with rounded corners; a radius past half the short side is clamped. */
export function roundedClip(canvas: Canvas, ck: CanvasKit, clip: { rect: CkRect; radius: number }) {
  const [left = 0, top = 0, right = 0, bottom = 0] = clip.rect;
  const r = Math.max(0, Math.min(clip.radius, Math.min(right - left, bottom - top) / 2));
  canvas.clipRRect(ck.RRectXY(clip.rect, r, r), ck.ClipOp.Intersect, true);
}

interface GradientBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly opacity?: number;
}

/**
 * A paint filling `box` with a straight two-colour gradient at `angleDeg` (0 runs left to
 * right, 90 top to bottom), through the box centre. Undefined when a colour does not resolve,
 * so the caller falls back to the plain fill. Deleting the paint frees its shader.
 */
export function gradientPaint(
  ctx: { readonly stage: CkStage; readonly theme: Theme },
  box: GradientBox,
  gradient: RectGradient,
): Paint | undefined {
  const from = resolveColor(gradient.from, ctx.theme.colors);
  const to = resolveColor(gradient.to, ctx.theme.colors);
  if (from === undefined || to === undefined) return undefined;
  const { ck } = ctx.stage;
  const rad = (gradient.angleDeg * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const half = (Math.abs(box.width * dx) + Math.abs(box.height * dy)) / 2;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const colour = (c: readonly number[]) =>
    ck.Color(c[0] ?? 0, c[1] ?? 0, c[2] ?? 0, (c[3] ?? 255) / 255);
  const shader = ck.Shader.MakeLinearGradient(
    [cx - dx * half, cy - dy * half],
    [cx + dx * half, cy + dy * half],
    [colour(from), colour(to)],
    null,
    ck.TileMode.Clamp,
  );
  const paint = new ck.Paint();
  paint.setAntiAlias(true);
  paint.setShader(shader);
  paint.setAlphaf(Math.min(1, Math.max(0, box.opacity ?? 1)));
  shader.delete();
  return paint;
}
