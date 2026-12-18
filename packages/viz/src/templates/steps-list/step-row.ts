import type { DisplayColor, DisplayItem } from '../../domain/display-list.js';
import type { Box } from '../../domain/safe-area.js';
import type { FrameContext } from '../../domain/template.js';
import { lineHeight } from '../../domain/text-fit.js';
import { bodyFont, displayFont } from '../../domain/theme.js';
import { dot } from '../../layout/shapes.js';
import { textBlock, type TextBlock } from '../../layout/text-items.js';

/** When step `index` starts ticking in: spread evenly from the entry to the fade-out. */
export function stepStart(ctx: FrameContext, index: number, count: number): number {
  const { inMs, itemInMs } = ctx.motion.timing;
  const lastStart = Math.max(inMs, ctx.motion.exitStartMs - itemInMs - 400);
  return count <= 1 ? 0 : (lastStart * index) / (count - 1);
}

/** The step drawn in the accent colour: the newest one on screen. */
export function newestStep(ctx: FrameContext, count: number): number {
  let newest = 0;
  for (let i = 0; i < count; i++) {
    if (ctx.motion.localMs >= stepStart(ctx, i, count)) newest = i;
  }
  return newest;
}

/** The numbered circle: big enough for a number at the 4% minimum. */
export function badgeSize(ctx: FrameContext): number {
  return Math.round(Math.max(ctx.bodyPx * 1.35, ctx.minTextPx * 1.6));
}

export interface StepOptions {
  readonly ctx: FrameContext;
  readonly text: string;
  readonly index: number;
  readonly top: number;
  readonly accent: boolean;
  readonly body: Box;
  /** Size to set the label at (actions keep one size for every text a step can show). */
  readonly preferredPx?: number;
  /** `win` / `lose` colouring for the badge and label (actions only). */
  readonly tone?: DisplayColor;
}

/** The step's label, beside its badge. */
export function stepLabel(options: StepOptions): TextBlock {
  const { ctx, index, top, body } = options;
  const badge = badgeSize(ctx);
  return textBlock(ctx, {
    text: options.text,
    path: `data.steps[${String(index)}]`,
    x: body.x + badge + ctx.minTextPx * 0.5,
    y: top + (badge - lineHeight(ctx.bodyPx)) / 2,
    maxWidth: body.width - badge - ctx.minTextPx * 0.5,
    preferredPx: options.preferredPx ?? ctx.bodyPx,
    font: bodyFont(ctx.theme),
    maxLines: 2,
    ...(options.tone === undefined ? {} : { color: options.tone }),
  });
}

/** Badge circle, its number, then the label lines. */
export function stepItems(options: StepOptions): DisplayItem[] {
  const { ctx, index, top, body, tone } = options;
  const badge = badgeSize(ctx);
  const filled = tone !== undefined || options.accent;
  const number: DisplayItem = {
    kind: 'text',
    text: String(index + 1),
    x: body.x + badge / 2,
    y: top + (badge - ctx.minTextPx) / 2,
    font: { ...displayFont(ctx.theme), sizePx: ctx.minTextPx },
    align: 'center',
    color: filled ? 'background' : 'text',
  };
  const circle = dot({
    cx: body.x + badge / 2,
    cy: top + badge / 2,
    r: badge / 2,
    fill: tone ?? (options.accent ? 'accent' : 'neutral'),
  });
  return [circle, number, ...stepLabel(options).items];
}
