// Hook card (decision 0013): when the plan has a hook, the report must show it from the first
// frame as a `hook` cue, with no caption on screen while it shows (unless the plan keeps them),
// and captions back after it.
import type { EditPlan, RenderReport } from '@reelsmith/schema';
import { z } from 'zod';
import { verdict, type CheckResult } from './check-result.js';

const PlanHookSchema = z.object({ captions: z.enum(['hide', 'show']).optional() });

export interface HookCheckInput {
  readonly plan: Pick<EditPlan, 'style'>;
  readonly report: Pick<RenderReport, 'cueEvents' | 'captionEvents' | 'durationMs'>;
  /** One frame, in ms: the caption and cue spans are snapped to frames separately. */
  readonly frameMs: number;
}

type Span = { readonly startMs: number; readonly endMs: number };

function overlapMs(a: Span, b: Span): number {
  return Math.min(a.endMs, b.endMs) - Math.max(a.startMs, b.startMs);
}

function captionProblems(input: HookCheckInput, hook: Span, hide: boolean): string[] {
  const { captionEvents } = input.report;
  const problems: string[] = [];
  if (hide) {
    const shown = captionEvents.filter((event) => overlapMs(event, hook) > input.frameMs);
    const first = shown[0];
    if (first !== undefined)
      problems.push(`caption "${first.text}" shows at ${String(first.startMs)} ms under the hook`);
  }
  const back = captionEvents.some((event) => event.endMs > hook.endMs);
  if (!back && hook.endMs < input.report.durationMs)
    problems.push('no caption comes back after the hook');
  return problems;
}

/** Empty when the plan has no hook; the plan's `captions: "show"` keeps captions on. */
export function checkHook(input: HookCheckInput): CheckResult[] {
  const raw = input.plan.style.slots['hook'];
  if (raw === undefined) return [];
  const planned = PlanHookSchema.safeParse(raw);
  const hide = !planned.success || planned.data.captions !== 'show';
  const hook = input.report.cueEvents.find((event) => event.slot === 'hook');
  if (hook === undefined)
    return [verdict('hook', { pass: false, detail: 'the plan has a hook but no hook cue event' })];
  const problems = [
    ...(hook.startMs === 0 ? [] : [`the hook starts at ${String(hook.startMs)} ms, not 0`]),
    ...captionProblems(input, hook, hide),
  ];
  const span = `hook cue 0–${String(hook.endMs)} ms`;
  const captions = hide ? 'captions hidden during it and back after' : 'captions kept on';
  return [
    verdict('hook', {
      pass: problems.length === 0,
      detail: problems.length === 0 ? `${span}; ${captions}` : `${span}; ${problems.join('; ')}`,
      metrics: { hookEndMs: hook.endMs },
    }),
  ];
}
