import {
  buildTimeline,
  canvasSize,
  engineError,
  err,
  ok,
  type Analysis,
  type EditPlan,
  type EngineError,
  type PlanIssue,
  type Result,
  type Timeline,
} from '@reelsmith/schema';
import { buildCaptionUnits, type CaptionUnit } from '../domain/caption-units.js';
import { captionScriptIssues } from '../domain/caption-warnings.js';
import { scheduleCues, type ScheduledCue } from '../domain/cue-schedule.js';
import { designSizeOf } from '../domain/frame-layout.js';
import type { Size } from '../domain/geometry.js';
import { injectSlots } from '../domain/lottie-inject.js';
import { readCueMarkers } from '../domain/lottie-markers.js';
import type { BinderConfig, BoundCue } from '../domain/binder.js';
import { cueAnchorRules, type CueAnchorRule } from '../domain/slot-baseline.js';
import { bindSlots, readBinderConfigs } from '../domain/slot-binders.js';
import { checkTemplateForBinders } from '../domain/template-check.js';
import type { StyleFiles } from '../ports/style-source.port.js';

/** One cue ready to play: when it shows and the template filled with its words. */
interface PreparedCue {
  /** Unique across cue groups: `<slot>/<id>`. */
  readonly key: string;
  readonly schedule: ScheduledCue;
  readonly lottie: unknown;
}

/** Everything the render needs that does not depend on pixels or fonts. */
export interface PreparedRender {
  readonly timeline: Timeline;
  /**
   * Empty when captions are off or no word is kept. Pages are built later, with the real
   * fonts (`layoutCaptions`), so a line never outgrows the safe box.
   */
  readonly captionUnits: readonly CaptionUnit[];
  readonly cues: readonly PreparedCue[];
  /** Slots placed from the head (`x-reelsmith.placement`); empty keeps every cue as designed. */
  readonly anchorRules: readonly CueAnchorRule[];
  /** False when analyze has no person mask: the masked speaker pass is skipped. */
  readonly maskReady: boolean;
  /** The style's design canvas (its template's size; 9:16 when it has none). */
  readonly designSize: Size;
  /** Warnings only; any error stops the render before a pixel is drawn. */
  readonly issues: readonly PlanIssue[];
}

/** The first plan error as an EngineError, so render can return it. */
export function issuesToError(errors: readonly PlanIssue[]): EngineError | undefined {
  const [first] = errors;
  if (first === undefined) return undefined;
  const more = errors.length > 1 ? ` (and ${String(errors.length - 1)} more problems)` : '';
  const where = first.path === '' ? '' : ` at ${first.path}`;
  return engineError(first.code, `${first.message}${where}${more}`, first.hint);
}

function scheduleGroup(
  config: BinderConfig,
  bound: readonly BoundCue[],
  context: { template: unknown; durationMs: number },
): Result<PreparedCue[], EngineError> {
  const markers = readCueMarkers(context.template, config.slot);
  if (!markers.ok) return markers;
  const requests = bound.filter((cue) => cue.slot === config.slot);
  const schedule = scheduleCues(requests, {
    markers: markers.value,
    durationMs: context.durationMs,
  });
  const cues: PreparedCue[] = [];
  for (const item of schedule) {
    const texts = requests.find((cue) => cue.id === item.id)?.texts ?? {};
    const lottie = injectSlots(context.template, { texts, colors: {} });
    if (!lottie.ok) return lottie;
    cues.push({ key: `${item.slot}/${item.id}`, schedule: item, lottie: lottie.value });
  }
  return ok(cues);
}

function prepareCues(style: StyleFiles, input: { plan: EditPlan; analysis: Analysis }) {
  const configs = readBinderConfigs(style.slotSchema);
  if (!configs.ok) return configs;
  const [problem] = checkTemplateForBinders(style.template, configs.value);
  if (problem !== undefined) return err(problem);
  const anchorRules = cueAnchorRules(configs.value, style.template);
  if (!anchorRules.ok) return anchorRules;
  const timeline = buildTimeline(input.plan, input.analysis);
  const bindInput = {
    slots: input.plan.style.slots,
    timeline,
    analysis: input.analysis,
    captionOverrides: input.plan.captions.overrides,
  };
  const bound = bindSlots(bindInput, configs.value);
  const failure = issuesToError(bound.issues.filter((issue) => issue.severity === 'error'));
  if (failure !== undefined) return err(failure);
  const context = { template: style.template, durationMs: timeline.durationMs };
  const cues: PreparedCue[] = [];
  for (const config of configs.value) {
    const group = scheduleGroup(config, bound.cues, context);
    if (!group.ok) return group;
    cues.push(...group.value);
  }
  return ok({ timeline, cues, anchorRules: anchorRules.value, issues: bound.issues });
}

function maskIssue(analysis: Analysis): PlanIssue[] {
  if (analysis.masks.person === 'ready') return [];
  return [
    {
      severity: 'warning',
      code: 'MASK_UNAVAILABLE',
      path: '',
      message: `No person mask (masks.person is "${analysis.masks.person}"), so cues are drawn over the speaker.`,
      hint: 'On macOS, analyze the clip again with the vision helper installed.',
    },
  ];
}

/**
 * Works out the whole render before any pixel: the output timeline, caption units,
 * the scheduled cues with their filled templates, and the warnings. Pure.
 */
export function prepareRender(
  plan: EditPlan,
  analysis: Analysis,
  style: StyleFiles,
): Result<PreparedRender, EngineError> {
  const cues = prepareCues(style, { plan, analysis });
  if (!cues.ok) return cues;
  const units = plan.captions.enabled ? buildCaptionUnits(cues.value.timeline.words) : [];
  return ok({
    timeline: cues.value.timeline,
    captionUnits: units,
    cues: cues.value.cues,
    anchorRules: cues.value.anchorRules,
    maskReady: analysis.masks.person === 'ready',
    designSize: designSizeOf(style.template, canvasSize('9:16')),
    issues: [...cues.value.issues, ...captionScriptIssues(units), ...maskIssue(analysis)],
  });
}
