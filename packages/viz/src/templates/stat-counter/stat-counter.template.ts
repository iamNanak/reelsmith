import { interpolateNumber } from 'd3-interpolate';
import type { DisplayItem } from '../../domain/display-list.js';
import { formatForSpeech, formatLike } from '../../domain/number-format.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { bodyFont, displayFont, onPaper } from '../../domain/theme.js';
import { highlightBoxed } from '../../layout/highlight-box.js';
import { textBlock } from '../../layout/text-items.js';
import { StatCounterSlots, type StatCounterData } from './slots.schema.js';

function frame(data: StatCounterData, ctx: FrameContext): DisplayItem[] {
  const { box } = ctx;
  const final = formatForSpeech(data.value, data.unit);
  const current = interpolateNumber(data.from ?? 0, data.value)(ctx.motion.value);
  const centerX = box.x + box.width / 2;
  const numberPx = Math.min(box.height * 0.5, ctx.size.height * 0.16);
  // Size the number for where it lands, so the font does not change while it counts.
  const number = textBlock(ctx, {
    text: final,
    path: 'data.value',
    x: centerX,
    y: 0,
    maxWidth: box.width,
    preferredPx: numberPx,
    font: displayFont(ctx.theme),
    align: 'center',
    color: 'accent',
  });
  const label = textBlock(ctx, {
    text: data.label,
    path: 'data.label',
    x: centerX,
    y: 0,
    maxWidth: box.width,
    preferredPx: Math.max(ctx.minTextPx, number.sizePx * 0.32),
    font: bodyFont(ctx.theme),
    maxLines: 2,
    align: 'center',
  });
  const gap = number.sizePx * 0.12;
  const top = box.y + Math.max(0, (box.height - number.height - gap - label.height) / 2);
  const shown = ctx.motion.value >= 1 ? final : formatLike(current, data.value, data.unit);
  const numbers = number.items.map((item) => ({ ...item, text: shown, y: top }));
  return [
    ...(onPaper(ctx.theme) ? highlightBoxed(numbers, box) : numbers),
    ...label.items.map((item) => ({ ...item, y: item.y + top + number.height + gap })),
  ];
}

export const statCounterTemplate = defineTemplate({
  id: 'stat-counter',
  summary: 'One big number rolling up to its value, with a label. Data: value, unit?, label, from?',
  layouts: ['full-screen', 'lower-plate', 'top-card', 'behind-speaker', 'split', 'face-circle'],
  slots: StatCounterSlots,
  example: { value: 3_200_000, label: 'people watched the launch' },
  frame,
});
