import { canvasSize, type EditPlan, type PlanIssue, type Timeline } from '@reelsmith/schema';
import type { BinderConfig, BoundCue } from '../domain/binder.js';
import { designSizeOf } from '../domain/frame-layout.js';
import { minTextPx } from '../domain/geometry.js';
import { isObject } from '../domain/lottie-json.js';
import type { FontProvider } from '../ports/font-provider.port.js';
import type { LayerPainter } from '../ports/layer-painter.port.js';
import type { StyleFiles } from '../ports/style-source.port.js';
import { loadHookLottie } from './hook-setup.js';
import { hookBrollIssues, hookEndOf, hookVisualIssues } from './hook-overlaps.js';
import { prepareBoundCues, type PreparedCue } from './prepare-cues.js';

/**
 * The hook card checks plan_edit runs beyond the binder's own (decision 0013, plan section 7):
 * a hook on a style without one, the hook winning the opening over featured cues, split screens
 * and visuals, and, when a measurer is given, text too wide even at the smallest size.
 */

/** The slot name plans use for the hook card (decision 0013). */
const HOOK_SLOT = 'hook';

/**
 * Measures the hook card's lines in the font render will use, so HOOK_TEXT_OVERFLOW reaches
 * plan_edit. The canvaskit painter implements `measureCueText`; fonts come from the style.
 */
export interface HookTextMeasure {
  readonly painter: Pick<LayerPainter, 'measureCueText'>;
  readonly fonts: Pick<FontProvider, 'bundled' | 'styleFonts'>;
}

/** SLOT_INVALID when the plan has a hook but the style has no `hook` slot. */
export function hookSlotIssue(
  slots: unknown,
  configs: readonly BinderConfig[],
  styleId: string,
): PlanIssue | undefined {
  if (!isObject(slots) || slots[HOOK_SLOT] === undefined) return undefined;
  if (configs.some((config) => config.slot === HOOK_SLOT)) return undefined;
  return {
    severity: 'error',
    code: 'SLOT_INVALID',
    path: `style.slots.${HOOK_SLOT}`,
    message: `Style "${styleId}" has no hook card, so style.slots.${HOOK_SLOT} cannot be used.`,
    hint: 'Remove style.slots.hook, or pick a style that lists hook presets in list_assets.',
  };
}

export interface HookCheckInput {
  readonly plan: EditPlan;
  readonly timeline: Timeline;
  readonly style: StyleFiles;
  readonly configs: readonly BinderConfig[];
  readonly cues: readonly BoundCue[];
}

/** HOOK_TEXT_OVERFLOW from the real font, as render reports it; a warning in v1. */
async function overflowIssues(
  cue: PreparedCue | undefined,
  style: StyleFiles,
  measure: HookTextMeasure | undefined,
): Promise<PlanIssue[]> {
  const hook = cue?.hook;
  if (cue === undefined || hook === undefined || measure === undefined) return [];
  const bundled = await measure.fonts.bundled();
  if (!bundled.ok) return [];
  const files = { bundled: bundled.value, style: await measure.fonts.styleFonts(style.id) };
  const minPx = minTextPx(designSizeOf(style.template, canvasSize('9:16')).height);
  const loaded = loadHookLottie(measure.painter, { ...cue, hook }, { files, minTextPx: minPx });
  if (!loaded.ok) return [];
  return loaded.value.issues.map((issue) => ({ ...issue, severity: 'warning' }));
}

/**
 * The hook card against the rest of the plan, scheduled exactly as render schedules it: which
 * featured cues and split screens move after it, which visuals it covers, and (with a measurer)
 * whether its text fits. Nothing without a hook cue or once there are errors.
 */
export async function hookCheckIssues(
  input: HookCheckInput,
  measure?: HookTextMeasure,
): Promise<PlanIssue[]> {
  const { plan, timeline, style } = input;
  if (!input.cues.some((cue) => cue.opening === true)) return [];
  const context = { style, durationMs: timeline.durationMs };
  const prepared = prepareBoundCues(input.configs, input.cues, context);
  if (!prepared.ok) return [];
  const { cues } = prepared.value;
  const endMs = hookEndOf(cues);
  const issues = [
    ...prepared.value.issues,
    ...hookVisualIssues(plan, timeline, endMs),
    ...hookBrollIssues(plan, timeline, endMs),
  ];
  const hookCue = cues.find((cue) => cue.hook !== undefined);
  return [...issues, ...(await overflowIssues(hookCue, style, measure))];
}
