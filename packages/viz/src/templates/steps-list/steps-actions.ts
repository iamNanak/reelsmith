import { scaleBand } from 'd3-scale';
import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
import { easedProgress } from '../../domain/motion.js';
import type { Box } from '../../domain/safe-area.js';
import type { VisualAction } from '../../domain/steps-slot.js';
import type { FrameContext } from '../../domain/template.js';
import { lineHeight } from '../../domain/text-fit.js';
import { boardState, type BoardState } from '../../layout/step-effects.js';
import {
  boardTitle,
  latestRevealed,
  pillItems,
  pillRoom,
  revealTargets,
  swappedText,
  toneOf,
  targetTexts,
  widestText,
} from '../short-list/board-parts.js';
import type { StepsListData } from './slots.schema.js';
import { badgeSize, newestStep, stepItems, stepLabel, stepStart } from './step-row.js';

/** The height a step would like: two label lines and a gap. */
export function naturalStepHeight(ctx: FrameContext): number {
  return lineHeight(ctx.bodyPx) * 2 + ctx.minTextPx * 0.6;
}

export function reportStepsTooDense(ctx: FrameContext, count: number): void {
  ctx.report({
    severity: 'error',
    code: 'TOO_DENSE',
    path: 'data.steps',
    message: `${String(count)} steps do not fit in the ${ctx.layout} area of this frame`,
    hint: 'Use fewer steps, drop the title, or use layout "full-screen".',
  });
}

interface Board {
  readonly ctx: FrameContext;
  readonly steps: readonly string[];
  readonly actions: readonly VisualAction[];
  readonly state: BoardState;
}

/** How far each step has appeared: on its reveal when any step has one, else today's tick-in. */
function shownOf({ ctx, steps, state }: Board): (index: number) => number {
  if (state.anyReveal) return (index) => state.target(String(index + 1)).shown;
  const count = steps.length;
  return (index) => {
    const start = stepStart(ctx, index, count);
    return easedProgress(ctx.motion.localMs, start, start + ctx.motion.timing.itemInMs);
  };
}

/** The newest revealed step; before any reveal, the last step without its own reveal. */
function accentOf({ ctx, steps, actions, state }: Board): number | undefined {
  if (!state.anyReveal) return newestStep(ctx, steps.length);
  const latest = latestRevealed(actions, ctx, steps.length);
  if (latest !== undefined) return latest;
  const targeted = revealTargets(actions);
  return steps.map((_, i) => i).findLast((i) => !targeted.has(String(i + 1)));
}

interface StepAt {
  readonly index: number;
  readonly top: number;
  readonly body: Box;
  readonly accent: boolean;
}

/** One step with its actions: one label size for every text it can show, swap, tone and dim. */
function boardStep(board: Board, at: StepAt): DisplayItem[] {
  const { ctx, actions } = board;
  const id = String(at.index + 1);
  const target = board.state.target(id);
  const own = board.steps[at.index] ?? '';
  const reserve = widestText(targetTexts(actions, id, own));
  const preferredPx = stepLabel({ ctx, ...at, text: reserve }).sizePx;
  const tone = toneOf(target);
  const options = { ctx, ...at, preferredPx, ...(tone === undefined ? {} : { tone }) };
  const label = stepLabel({ ...options, text: target.text ?? own });
  const badge = stepItems({ ...options, text: target.text ?? own }).slice(0, 2);
  const text = swappedText(board, {
    ...{ id, own, target, items: label.items },
    box: { x: label.items[0]?.x ?? 0, y: at.top, width: label.width, height: label.height },
    draw: (old) => stepLabel({ ...options, text: old }).items,
  });
  return [...badge, ...text].map((item) => fadeItem(item, target.dim));
}

/** The steps when `data.actions` drive them (Decisions 2 and 3); absent actions never come here. */
export function stepsBoardFrame(data: StepsListData, ctx: FrameContext): DisplayItem[] {
  const actions = data.actions ?? [];
  const board: Board = { ctx, steps: data.steps, actions, state: boardState(actions, ctx) };
  const count = data.steps.length;
  const pill = pillRoom(ctx, actions);
  const contentHeight = naturalStepHeight(ctx) * count + pill;
  const titled = boardTitle(ctx, { title: data.title, actions, state: board.state, contentHeight });
  const { body } = titled;
  const band = scaleBand<number>()
    .domain(data.steps.map((_, i) => i))
    .range([body.y, body.y + body.height - pill]);
  if (band.bandwidth() < badgeSize(ctx) * 1.1) reportStepsTooDense(ctx, count);
  const shown = shownOf(board);
  const accent = accentOf(board);
  const steps = data.steps.flatMap((_, index) => {
    const at = { index, top: band(index) ?? body.y, body, accent: index === accent };
    const items = boardStep(board, at);
    const progress = shown(index);
    return progress <= 0 ? [] : items.map((item) => fadeItem(item, progress));
  });
  const pillTop = body.y + body.height - pill;
  return [...titled.items, ...steps, ...pillItems(board, pillTop)];
}
