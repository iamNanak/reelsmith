import type { DisplayItem } from '../../domain/display-list.js';
import { easedProgress } from '../../domain/motion.js';
import { staggerOffset } from '../../domain/motion-timing.js';
import { formatLike } from '../../domain/number-format.js';
import { checkOneHighlight } from '../../domain/slots.js';
import { defineTemplate, type FrameContext, type VizIssue } from '../../domain/template.js';
import { estimateTextWidth, lineHeight } from '../../domain/text-fit.js';
import { bodyFont, displayFont } from '../../domain/theme.js';
import { textBlock } from '../../layout/text-items.js';
import { PollSlots, type PollData } from './slots.schema.js';

function totalOf(data: PollData): number {
  return data.options.reduce((sum, option) => sum + option.percent, 0);
}

/** The highlighted option, else the unique largest share; none on a tie. */
function winnerIndex(data: PollData): number {
  const flagged = data.options.findIndex((option) => option.highlight === true);
  if (flagged >= 0) return flagged;
  const top = Math.max(...data.options.map((option) => option.percent));
  const tops = data.options.flatMap((option, i) => (option.percent === top ? [i] : []));
  return tops.length === 1 ? (tops[0] ?? -1) : -1;
}

interface Rows {
  readonly top: number;
  readonly height: number;
  readonly gap: number;
}

/** Row height: natural, shrunk to fit; the block is centred unless behind the speaker. */
interface LayoutOptions {
  readonly data: PollData;
  readonly ctx: FrameContext;
  readonly used: number;
  readonly extra: number;
}

function rowsLayout(options: LayoutOptions): Rows {
  const { data, ctx, used, extra } = options;
  const count = data.options.length;
  const gap = Math.round(ctx.bodyPx * 0.4);
  const natural = Math.round(ctx.bodyPx * 2);
  const room = ctx.box.height - used - extra;
  const height = Math.min(natural, (room - gap * (count - 1)) / count);
  if (height < ctx.minTextPx * 1.3) {
    ctx.report({
      severity: 'error',
      code: 'TOO_DENSE',
      path: 'data.options',
      message: `${String(count)} options do not fit in the ${ctx.layout} area of this frame`,
      hint: 'Use fewer options, a shorter question, or layout "full-screen".',
    });
  }
  const block = used + extra + height * count + gap * (count - 1);
  const offset = ctx.layout === 'behind-speaker' ? 0 : Math.max(0, (ctx.box.height - block) / 2);
  return { top: ctx.box.y + offset + used, height: Math.max(height, 4), gap };
}

interface RowOptions {
  readonly data: PollData;
  readonly ctx: FrameContext;
  readonly rows: Rows;
  readonly index: number;
  readonly winner: number;
}

function rowBars(options: RowOptions, y: number): DisplayItem[] {
  const { data, ctx, rows, index, winner } = options;
  const option = data.options[index];
  if (option === undefined) return [];
  const { box, motion } = ctx;
  const delay = staggerOffset(motion.timing, index, data.options.length);
  const progress = easedProgress(motion.localMs, delay, motion.settleMs);
  const share = option.percent / totalOf(data);
  const landed = motion.localMs >= motion.settleMs;
  const radius = rows.height * 0.25;
  const track: DisplayItem = {
    kind: 'rect',
    x: box.x,
    y,
    width: box.width,
    height: rows.height,
    fill: 'neutral',
    radius,
    opacity: 0.25,
  };
  const fillWidth = box.width * share * progress;
  const fill: DisplayItem = {
    kind: 'rect',
    x: box.x,
    y,
    width: fillWidth,
    height: rows.height,
    fill: landed && index === winner ? 'accent' : 'neutral',
    radius,
  };
  return [track, ...(fillWidth < 1 ? [] : [fill])];
}

function rowTexts(options: RowOptions, y: number): DisplayItem[] {
  const { data, ctx, rows, index } = options;
  const option = data.options[index];
  if (option === undefined) return [];
  const { box, motion } = ctx;
  const pad = ctx.bodyPx * 0.5;
  const delay = staggerOffset(motion.timing, index, data.options.length);
  const progress = easedProgress(motion.localMs, delay, motion.settleMs);
  const percentText = formatLike(option.percent * progress, option.percent, '%');
  const percentWidth = estimateTextWidth(
    formatLike(option.percent, option.percent, '%'),
    ctx.bodyPx,
  );
  const textY = y + (rows.height - lineHeight(ctx.bodyPx)) / 2;
  const label = textBlock(ctx, {
    text: option.label,
    path: `data.options[${String(index)}].label`,
    x: box.x + pad,
    y: textY,
    maxWidth: box.width - pad * 3 - percentWidth,
    preferredPx: ctx.bodyPx,
    font: bodyFont(ctx.theme),
  });
  const percent: DisplayItem = {
    kind: 'text',
    text: percentText,
    x: box.x + box.width - pad,
    y: textY,
    font: { ...displayFont(ctx.theme), sizePx: ctx.bodyPx },
    align: 'right',
    color: 'text',
  };
  return [...label.items, percent];
}

function rowItems(options: RowOptions): DisplayItem[] {
  const { data, rows, index } = options;
  if (data.options[index] === undefined) return [];
  const y = rows.top + index * (rows.height + rows.gap);
  return [...rowBars(options, y), ...rowTexts(options, y)];
}

function frame(data: PollData, ctx: FrameContext): DisplayItem[] {
  const { box } = ctx;
  const question = textBlock(ctx, {
    text: data.question,
    path: 'data.question',
    x: box.x,
    y: box.y,
    maxWidth: box.width,
    preferredPx: ctx.bodyPx * 1.25,
    font: displayFont(ctx.theme),
    maxLines: 2,
  });
  const gap = Math.round(ctx.bodyPx * 0.6);
  const used = question.height + gap;
  const votesHeight = data.votes === undefined ? 0 : gap + lineHeight(ctx.bodyPx);
  const rows = rowsLayout({ data, ctx, used, extra: votesHeight });
  const winner = winnerIndex(data);
  const bars = data.options.flatMap((_, index) => rowItems({ data, ctx, rows, index, winner }));
  const shift = rows.top - used - box.y;
  const heading = question.items.map((item) => ({ ...item, y: item.y + shift }));
  const votes = voteItems(data, ctx, rows);
  return [...heading, ...bars, ...votes];
}

function voteItems(data: PollData, ctx: FrameContext, rows: Rows): DisplayItem[] {
  if (data.votes === undefined) return [];
  const count = data.options.length;
  const bottom = rows.top + count * rows.height + (count - 1) * rows.gap;
  const counted = formatLike(data.votes * ctx.motion.value, data.votes);
  return [
    {
      kind: 'text',
      text: `${counted} votes`,
      x: ctx.box.x,
      y: bottom + Math.round(ctx.bodyPx * 0.6),
      font: { ...bodyFont(ctx.theme), sizePx: ctx.bodyPx },
      align: 'left',
      color: 'text',
      opacity: 0.7,
    },
  ];
}

function check(data: PollData): VizIssue[] {
  const sum = Math.round(totalOf(data) * 100) / 100;
  const total: VizIssue[] =
    Math.abs(sum - 100) > 1
      ? [
          {
            severity: 'warning',
            code: 'POLL_TOTAL_NOT_100',
            path: 'data.options',
            message: `The options add up to ${String(sum)}%; the bars are scaled so they add up to 100%`,
            hint: "Give each option's share of the votes so they add up to 100.",
          },
        ]
      : [];
  return [...checkOneHighlight(data.options, 'data.options'), ...total];
}

export const pollTemplate = defineTemplate({
  id: 'poll',
  summary:
    'A poll: 2–4 options fill to their share and the winner lights up. Data: question, options[{label, percent, highlight?}], votes?',
  layouts: ['full-screen', 'behind-speaker', 'split', 'face-circle'],
  slots: PollSlots,
  example: {
    question: 'Rent or buy?',
    options: [
      { label: 'Rent', percent: 62 },
      { label: 'Buy', percent: 31 },
      { label: 'Depends', percent: 7 },
    ],
    votes: 12480,
  },
  check,
  frame,
});
