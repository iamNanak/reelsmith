import { scaleBand } from 'd3-scale';
import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
import { easedProgress } from '../../domain/motion.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { withTitle } from '../../layout/title.js';
import { StepsListSlots, type StepsListData } from './slots.schema.js';
import { naturalStepHeight, reportStepsTooDense, stepsBoardFrame } from './steps-actions.js';
import { badgeSize, newestStep, stepItems, stepStart } from './step-row.js';

/** Today's steps: they tick in evenly across the visual; the newest is the accent. */
function plainFrame(data: StepsListData, ctx: FrameContext): DisplayItem[] {
  const count = data.steps.length;
  const titled = withTitle(ctx, data.title, naturalStepHeight(ctx) * count);
  const band = scaleBand<number>()
    .domain(data.steps.map((_, i) => i))
    .range([titled.body.y, titled.body.y + titled.body.height]);
  if (band.bandwidth() < badgeSize(ctx) * 1.1) reportStepsTooDense(ctx, count);
  const newest = newestStep(ctx, count);
  const steps = data.steps.flatMap((text, index) => {
    const shown = easedProgress(
      ctx.motion.localMs,
      stepStart(ctx, index, count),
      stepStart(ctx, index, count) + ctx.motion.timing.itemInMs,
    );
    if (shown <= 0) return [];
    const top = band(index) ?? titled.body.y;
    const items = stepItems({ ctx, text, index, top, accent: index === newest, body: titled.body });
    return items.map((item) => fadeItem(item, shown));
  });
  return [...titled.items, ...steps];
}

function frame(data: StepsListData, ctx: FrameContext): DisplayItem[] {
  return data.actions === undefined || data.actions.length === 0
    ? plainFrame(data, ctx)
    : stepsBoardFrame(data, ctx);
}

export const stepsListTemplate = defineTemplate({
  id: 'steps-list',
  summary:
    'Numbered steps that tick in one by one; the newest is highlighted. Optional actions target a step by its number ("1".."6"); a reveal shows its step on the word instead of the even tick-in. Data: title?, steps[2–6], actions? [{atWord, do: reveal|focus|win|lose|pill|title, target (reveal/focus/win/lose): "1".."6", text?}]',
  layouts: ['full-screen', 'behind-speaker', 'split', 'face-circle'],
  slots: StepsListSlots,
  example: {
    title: 'Three steps',
    steps: ['Hook in one second', 'Cut every pause', 'End on a question'],
  },
  actionTargets: (data) => data.steps.map((_, index) => String(index + 1)),
  frame,
});
