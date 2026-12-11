import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
import type { DisplayColor } from '../../domain/display-list.js';
import { STAGE_HIGHLIGHT, STAGE_INK } from '../../domain/stage.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { bodyFont, displayFont, type ThemeFont } from '../../domain/theme.js';
import { textBlock, type TextBlock } from '../../layout/text-items.js';
import { itemStarts, progressFrom, reportTooDense } from '../../layout/reveal.js';
import { MathStageSlots, type MathStageData } from './slots.schema.js';

/** Where the block's middle sits in the box: a little above centre, clear of the captions. */
const BLOCK_AT = 0.4;

interface LineLook {
  readonly font: ThemeFont;
  readonly preferredPx: number;
  readonly color: DisplayColor;
}

/** Full-screen sits on the white stage in dark ink; a plate keeps the theme's colours. */
const onStage = (ctx: FrameContext) => ctx.layout === 'full-screen';

/** Large type, one idea a line; the result is the biggest and the only highlighted line. */
function lookOf(ctx: FrameContext, index: number, count: number): LineLook {
  const ink: DisplayColor = onStage(ctx) ? STAGE_INK : 'text';
  if (index === count - 1) {
    const color: DisplayColor = onStage(ctx) ? STAGE_INK : 'accent';
    return { font: displayFont(ctx.theme), preferredPx: ctx.bodyPx * 1.5, color };
  }
  if (index === 0)
    return { font: displayFont(ctx.theme), preferredPx: ctx.bodyPx * 1.3, color: ink };
  return { font: bodyFont(ctx.theme), preferredPx: ctx.bodyPx * 1.1, color: ink };
}

function lineBlocks(data: MathStageData, ctx: FrameContext) {
  const { box } = ctx;
  return data.lines.map((text, index) => {
    const look = lookOf(ctx, index, data.lines.length);
    return textBlock(ctx, {
      text,
      path: `data.lines[${String(index)}]`,
      x: box.x + box.width / 2,
      y: 0,
      maxWidth: box.width,
      preferredPx: Math.max(ctx.minTextPx, look.preferredPx),
      font: look.font,
      maxLines: 2,
      align: 'center',
      color: look.color,
    });
  });
}

/** The yellow marker behind the result on the stage, a little wider than its text. */
function highlight(ctx: FrameContext, block: TextBlock, y: number): DisplayItem[] {
  if (!onStage(ctx)) return [];
  const { box } = ctx;
  const width = Math.min(box.width, block.width + Math.round(block.sizePx * 0.5));
  const x = box.x + (box.width - width) / 2;
  return [{ kind: 'rect', x, y, width, height: block.height, fill: STAGE_HIGHLIGHT }];
}

function frame(data: MathStageData, ctx: FrameContext): DisplayItem[] {
  const blocks = lineBlocks(data, ctx);
  const gap = ctx.minTextPx * 0.35;
  const total = blocks.reduce((sum, b) => sum + b.height, 0) + gap * (blocks.length - 1);
  if (total > ctx.box.height) reportTooDense(ctx, 'data.lines', `${String(blocks.length)} lines`);
  const starts = itemStarts(ctx, data.lines);
  let top = ctx.box.y + Math.max(0, (ctx.box.height - total) * BLOCK_AT);
  return blocks.flatMap((block, index) => {
    const y = top;
    top += block.height + gap;
    const shown = progressFrom(ctx, starts[index] ?? 0);
    if (shown <= 0) return [];
    const marker = index === blocks.length - 1 ? highlight(ctx, block, y) : [];
    const items = block.items.map((item) => ({ ...item, y: item.y + y }));
    return [...marker, ...items].map((item) => fadeItem(item, shown));
  });
}

export const mathStageTemplate = defineTemplate({
  id: 'math-stage',
  summary:
    'A sum built line by line as it is said, one idea a line in large dark type on a white page, the result marked in yellow. Data: lines[2–4], result last',
  layouts: ['full-screen', 'behind-speaker', 'split'],
  slots: MathStageSlots,
  stage: true,
  example: {
    lines: ['1,200,000 images', 'divided by 6,000 seconds', '= 200 images a second'],
  },
  frame,
});
