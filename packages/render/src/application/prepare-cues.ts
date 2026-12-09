import {
  engineError,
  err,
  ok,
  type Analysis,
  type EditPlan,
  type EngineError,
  type Result,
  type Timeline,
} from '@reelsmith/schema';
import type { BindInput, BinderConfig, BoundCue } from '../domain/binder.js';
import { DEFAULT_CAPTION_DESIGN, type CaptionDesign } from '../domain/caption-paint.js';
import { scheduleCues, type ScheduledCue } from '../domain/cue-schedule.js';
import { HOOK_MARKER_GROUP, type CueLayer, type HookCue } from '../domain/hook-cue.js';
import { injectSlots } from '../domain/lottie-inject.js';
import { readCueMarkers } from '../domain/lottie-markers.js';
import type { StyleFiles } from '../ports/style-source.port.js';
import { resolveStyleCaptionDesign } from './resolve-caption-design.js';

/** One cue ready to play: when it shows, which Lottie it plays and that Lottie filled. */
export interface PreparedCue {
  /** Unique across cue groups: `<slot>/<id>`. */
  readonly key: string;
  readonly schedule: ScheduledCue;
  /**
   * The filled Lottie. A hook card's has only its palette colours here; its lines and plates
   * are filled at load time with the real font (hook-fill.ts, `loadCues`).
   */
  readonly lottie: unknown;
  /** The unfilled Lottie it plays: the style's template.json, or the hook preset's own file. */
  readonly template: unknown;
  /** 'back' (behind the speaker) for every style cue; 'front' for the hook card. */
  readonly layer: CueLayer;
  /** The hook card's resolved choices (position, caption mode, …); absent on other cues. */
  readonly hook?: HookCue;
}

/**
 * The binders' input for a plan on a style, as plan_edit and render both build it. The caption
 * highlight (for a hook palette of "captions") is the plan's caption preset with its tweaks, as
 * render resolves it; `captionFallback` is the design of a style without captions.json.
 */
export function styleBindInput(input: {
  plan: EditPlan;
  analysis: Analysis;
  style: StyleFiles;
  timeline: Timeline;
  captionFallback?: CaptionDesign;
}): BindInput {
  const { plan, style } = input;
  const fallback = input.captionFallback ?? DEFAULT_CAPTION_DESIGN;
  const caption = resolveStyleCaptionDesign(style, fallback, plan.captions);
  return {
    slots: plan.style.slots,
    timeline: input.timeline,
    analysis: input.analysis,
    captionOverrides: plan.captions.overrides,
    ...(style.hooks === undefined ? {} : { hooks: style.hooks }),
    captionHighlight: caption.design.highlightColor,
  };
}

interface CueSource {
  readonly template: unknown;
  /** Marker group: the slot for template.json cues, `hook` for a hook preset file. */
  readonly group: string;
}

function sourceFor(
  config: BinderConfig,
  first: BoundCue | undefined,
  style: StyleFiles,
): Result<CueSource, EngineError> {
  if (config.ownTemplate !== true) return ok({ template: style.template, group: config.slot });
  const preset = first?.hook?.preset ?? '';
  const template = style.hookTemplates?.[preset];
  if (template !== undefined) return ok({ template, group: HOOK_MARKER_GROUP });
  return err(
    engineError(
      'TEMPLATE_INVALID',
      `Style "${style.id}" has no Lottie for hook preset "${preset}".`,
      'Each hooks.json preset needs its hooks/<preset>.json file.',
    ),
  );
}

function prepareOne(
  item: ScheduledCue,
  request: BoundCue,
  template: unknown,
): Result<PreparedCue, EngineError> {
  const { hook } = request;
  const colors = hook?.colors ?? {};
  const lottie = injectSlots(template, { texts: request.texts, colors });
  if (!lottie.ok) return lottie;
  return ok({
    key: `${item.slot}/${item.id}`,
    schedule: item,
    lottie: lottie.value,
    template,
    layer: request.layer ?? 'back',
    ...(hook === undefined ? {} : { hook }),
  });
}

/** Schedules cues that share one Lottie: one at a time, from that Lottie's markers. */
function scheduleGroup(
  requests: readonly BoundCue[],
  source: CueSource,
  durationMs: number,
): Result<PreparedCue[], EngineError> {
  const markers = readCueMarkers(source.template, source.group);
  if (!markers.ok) return markers;
  const schedule = scheduleCues(requests, { markers: markers.value, durationMs });
  const cues: PreparedCue[] = [];
  for (const item of schedule) {
    const request = requests.find((cue) => cue.id === item.id);
    if (request === undefined) continue;
    const cue = prepareOne(item, request, source.template);
    if (!cue.ok) return cue;
    cues.push(cue.value);
  }
  return ok(cues);
}

/**
 * Every bound cue scheduled and filled, slot by slot in schema order. A template.json slot is
 * one cue group (one cue on screen at a time); a binder with its own templates (`ownTemplate`,
 * the hook card) schedules each cue alone from its own file's markers.
 */
export function prepareBoundCues(
  configs: readonly BinderConfig[],
  bound: readonly BoundCue[],
  context: { style: StyleFiles; durationMs: number },
): Result<PreparedCue[], EngineError> {
  const cues: PreparedCue[] = [];
  for (const config of configs) {
    const requests = bound.filter((cue) => cue.slot === config.slot);
    const groups = config.ownTemplate === true ? requests.map((cue) => [cue]) : [requests];
    for (const group of groups) {
      const source = sourceFor(config, group[0], context.style);
      if (!source.ok) return source;
      const prepared = scheduleGroup(group, source.value, context.durationMs);
      if (!prepared.ok) return prepared;
      cues.push(...prepared.value);
    }
  }
  return ok(cues);
}
