import type { DisplayColor, DisplayText } from '../domain/display-list.js';
import type { FrameContext } from '../domain/template.js';
import type { ThemeFont } from '../domain/theme.js';
import { estimateTextWidth, fitText, lineHeight } from '../domain/text-fit.js';

export interface TextBlockOptions {
  readonly text: string;
  /** Where the text came from in the visual, e.g. "data.items[2].label", for issues. */
  readonly path: string;
  readonly x: number;
  /** Top of the first line. */
  readonly y: number;
  readonly maxWidth: number;
  readonly preferredPx: number;
  readonly font: ThemeFont;
  readonly maxLines?: number;
  readonly align?: DisplayText['align'];
  readonly color?: DisplayColor;
}

export interface TextBlock {
  readonly items: DisplayText[];
  /** Height used, in px. */
  readonly height: number;
  readonly sizePx: number;
  /** Widest line, estimated, in px. */
  readonly width: number;
}

function reportTooLong(ctx: FrameContext, options: TextBlockOptions): void {
  const lines = options.maxLines ?? 1;
  const perLine = Math.floor(options.maxWidth / (ctx.minTextPx * 0.6));
  ctx.report({
    severity: 'error',
    code: 'TEXT_TOO_LONG',
    path: options.path,
    message: `"${options.text}" does not fit in ${String(lines)} line(s) at the ${String(ctx.minTextPx)} px minimum on a ${String(ctx.size.width)}x${String(ctx.size.height)} frame`,
    hint: `Shorten it to about ${String(perLine * lines)} characters.`,
  });
}

/** Fitted, wrapped text as one display item per line. Reports text that cannot fit. */
export function textBlock(ctx: FrameContext, options: TextBlockOptions): TextBlock {
  const fitted = fitText({
    text: options.text,
    maxWidth: options.maxWidth,
    preferredPx: options.preferredPx,
    minPx: ctx.minTextPx,
    maxLines: options.maxLines ?? 1,
  });
  if (!fitted.fits) reportTooLong(ctx, options);
  const step = lineHeight(fitted.sizePx);
  const items = fitted.lines.map((line, index): DisplayText => ({
    kind: 'text',
    text: line,
    x: options.x,
    y: options.y + index * step,
    font: { family: options.font.family, weight: options.font.weight, sizePx: fitted.sizePx },
    align: options.align ?? 'left',
    color: options.color ?? 'text',
  }));
  const width = Math.max(0, ...fitted.lines.map((l) => estimateTextWidth(l, fitted.sizePx)));
  return { items, height: fitted.lines.length * step, sizePx: fitted.sizePx, width };
}
