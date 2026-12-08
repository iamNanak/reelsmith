import { scaleBand } from 'd3-scale';
import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
import { easedProgress, ENTRY_MS } from '../../domain/motion.js';
import type { Box } from '../../domain/safe-area.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { lineHeight } from '../../domain/text-fit.js';
import { bodyFont, displayFont } from '../../domain/theme.js';
import { dot } from '../../layout/shapes.js';
import { textBlock } from '../../layout/text-items.js';
import { withTitle } from '../../layout/title.js';
import { StepsListSlots, type StepsListData } from './slots.schema.js';

/** How long one step takes to tick in. */
const STEP_IN_MS = 350;

/** When step `index` starts ticking in: spread evenly from the entry to the fade-out. */
function stepStart(ctx: FrameContext, index: number, count: number): number {
  const lastStart = Math.max(ENTRY_MS, ctx.motion.exitStartMs - STEP_IN_MS - 400);
  return count <= 1 ? 0 : (lastStart * index) / (count - 1);
}

/** The step drawn in the accent colour: the newest one on screen. */
function newestStep(ctx: FrameContext, count: number): number {
  let newest = 0;
  for (let i = 0; i < count; i++) {
    if (ctx.motion.localMs >= stepStart(ctx, i, count)) newest = i;
  }
  return newest;
}

/** The numbered circle: big enough for a number at the 4% minimum. */
function badgeSize(ctx: FrameContext): number {
  return Math.round(Math.max(ctx.bodyPx * 1.35, ctx.minTextPx * 1.6));
}

interface StepOptions {
  readonly ctx: FrameContext;
  readonly text: string;
  readonly index: number;
  readonly top: number;
  readonly accent: boolean;
  readonly body: Box;
}

function stepItems(options: StepOptions): DisplayItem[] {
  const { ctx, index, top, body } = options;
  const badge = badgeSize(ctx);
  const label = textBlock(ctx, {
    text: options.text,
    path: `data.steps[${String(index)}]`,
    x: body.x + badge + ctx.minTextPx * 0.5,
    y: top + (badge - lineHeight(ctx.bodyPx)) / 2,
    maxWidth: body.width - badge - ctx.minTextPx * 0.5,
    preferredPx: ctx.bodyPx,
    font: bodyFont(ctx.theme),
    maxLines: 2,
  });
  const number: DisplayItem = {
    kind: 'text',
    text: String(index + 1),
    x: body.x + badge / 2,
    y: top + (badge - ctx.minTextPx) / 2,
    font: { ...displayFont(ctx.theme), sizePx: ctx.minTextPx },
    align: 'center',
    color: options.accent ? 'background' : 'text',
  };
  const circle = dot({
    cx: body.x + badge / 2,
    cy: top + badge / 2,
    r: badge / 2,
    fill: options.accent ? 'accent' : 'neutral',
  });
  return [circle, number, ...label.items];
}

function frame(data: StepsListData, ctx: FrameContext): DisplayItem[] {
  const count = data.steps.length;
  const natural = lineHeight(ctx.bodyPx) * 2 + ctx.minTextPx * 0.6;
  const titled = withTitle(ctx, data.title, natural * count);
  const band = scaleBand<number>()
    .domain(data.steps.map((_, i) => i))
    .range([titled.body.y, titled.body.y + titled.body.height]);
  if (band.bandwidth() < badgeSize(ctx) * 1.1) {
    ctx.report({
      severity: 'error',
      code: 'TOO_DENSE',
      path: 'data.steps',
      message: `${String(count)} steps do not fit in the ${ctx.layout} area of this frame`,
      hint: 'Use fewer steps, drop the title, or use layout "full-screen".',
    });
  }
  const newest = newestStep(ctx, count);
  const steps = data.steps.flatMap((text, index) => {
    const shown = easedProgress(
      ctx.motion.localMs,
      stepStart(ctx, index, count),
      stepStart(ctx, index, count) + STEP_IN_MS,
    );
    if (shown <= 0) return [];
    const top = band(index) ?? titled.body.y;
    const items = stepItems({ ctx, text, index, top, accent: index === newest, body: titled.body });
    return items.map((item) => fadeItem(item, shown));
  });
  return [...titled.items, ...steps];
}

export const stepsListTemplate = defineTemplate({
  id: 'steps-list',
  summary:
    'Numbered steps that tick in one by one; the newest is highlighted. Data: title?, steps[2–6]',
  layouts: ['full-screen', 'behind-speaker', 'split'],
  slots: StepsListSlots,
  example: {
    title: 'Three steps',
    steps: ['Hook in one second', 'Cut every pause', 'End on a question'],
  },
  frame,
});
