import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { bodyFont, displayFont, type ThemeFont } from '../../domain/theme.js';
import { textBlock } from '../../layout/text-items.js';
import { itemStarts, progressFrom, reportTooDense } from '../../layout/reveal.js';
import { MathStageSlots, type MathStageData } from './slots.schema.js';

/** Where the block's middle sits in the box: a little above centre, clear of the captions. */
const BLOCK_AT = 0.4;

interface LineLook {
  readonly font: ThemeFont;
  readonly preferredPx: number;
  readonly color: 'text' | 'accent';
}

/** The start and the result are big and bold; the working between them is smaller. */
function lookOf(ctx: FrameContext, index: number, count: number): LineLook {
  const result = index === count - 1;
  if (result)
    return { font: displayFont(ctx.theme), preferredPx: ctx.bodyPx * 1.3, color: 'accent' };
  if (index === 0)
    return { font: displayFont(ctx.theme), preferredPx: ctx.bodyPx * 1.15, color: 'text' };
  return { font: bodyFont(ctx.theme), preferredPx: ctx.bodyPx * 0.85, color: 'text' };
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
    return block.items.map((item) => fadeItem({ ...item, y: item.y + y }, shown));
  });
}

export const mathStageTemplate = defineTemplate({
  id: 'math-stage',
  summary:
    'A sum built line by line as it is said, the result in the accent colour, over the blurred speaker. Data: lines[2–4], result last',
  layouts: ['full-screen', 'behind-speaker', 'split'],
  slots: MathStageSlots,
  stage: true,
  example: {
    lines: ['1,200,000 images', 'divided by 6,000 seconds', '= 200 images a second'],
  },
  frame,
});
