import {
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
import type { BindInput, BinderConfig, BoundCue } from '../domain/binder.js';
import { DEFAULT_CAPTION_DESIGN, type CaptionDesign } from '../domain/caption-paint.js';
import { scheduleCues, type ScheduledCue } from '../domain/cue-schedule.js';
import { delayCuesAfterHook, hookEndMs, hookOverlapsCue } from '../domain/hook-wins.js';
import { HOOK_MARKER_GROUP, type CueLayer, type HookCue } from '../domain/hook-cue.js';
import { injectSlots } from '../domain/lottie-inject.js';
import { readCueMarkers, type CueMarkers } from '../domain/lottie-markers.js';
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

interface CueGroup {
  readonly slot: string;
  readonly requests: readonly BoundCue[];
  readonly source: CueSource;
  readonly markers: CueMarkers;
  /** The hook card's group: scheduled first, the others wait for it to end. */
  readonly opening: boolean;
}

/** Every cue group with its Lottie and markers, in schema order. */
function cueGroups(
  configs: readonly BinderConfig[],
  bound: readonly BoundCue[],
  style: StyleFiles,
): Result<CueGroup[], EngineError> {
  const groups: CueGroup[] = [];
  for (const config of configs) {
    const requests = bound.filter((cue) => cue.slot === config.slot);
    const sets = config.ownTemplate === true ? requests.map((cue) => [cue]) : [requests];
    for (const set of sets) {
      const source = sourceFor(config, set[0], style);
      if (!source.ok) return source;
      const markers = readCueMarkers(source.value.template, source.value.group);
      if (!markers.ok) return markers;
      const opening = set.some((cue) => cue.opening === true);
      groups.push({
        slot: config.slot,
        requests: set,
        source: source.value,
        markers: markers.value,
        opening,
      });
    }
  }
  return ok(groups);
}

/** Schedules one group's cues (one at a time, from its Lottie's markers) and fills them. */
function scheduleGroup(group: CueGroup, durationMs: number): Result<PreparedCue[], EngineError> {
  const { requests, source, markers } = group;
  const schedule = scheduleCues(requests, { markers, durationMs });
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

/** A group with its cues moved after the hook (hook-wins.ts), and the warning that says so. */
function afterHook(group: CueGroup, endMs: number | undefined) {
  if (endMs === undefined || group.opening) return { group, issue: undefined };
  const delayed = delayCuesAfterHook(group.requests, { markers: group.markers, endMs });
  const issue = hookOverlapsCue(group.slot, { ...delayed, endMs });
  return { group: { ...group, requests: delayed.requests }, issue };
}

/** The prepared cues plus HOOK_OVERLAPS_CUE warnings for cues moved after the hook card. */
export interface PreparedCues {
  readonly cues: readonly PreparedCue[];
  readonly issues: readonly PlanIssue[];
}

/**
 * Every bound cue scheduled and filled, slot by slot in schema order. A template.json slot is
 * one cue group (one cue on screen at a time); a binder with its own templates (`ownTemplate`,
 * the hook card) schedules each cue alone from its own file's markers. The hook card is
 * scheduled first: it wins the opening, so other cues that would show while it is on start
 * after it ends (decision 0013). Without a hook every cue is scheduled exactly as before.
 */
export function prepareBoundCues(
  configs: readonly BinderConfig[],
  bound: readonly BoundCue[],
  context: { style: StyleFiles; durationMs: number },
): Result<PreparedCues, EngineError> {
  const groups = cueGroups(configs, bound, context.style);
  if (!groups.ok) return groups;
  const { durationMs } = context;
  const hooks = groups.value.filter((group) => group.opening);
  const endMs = hookEndMs(
    hooks.flatMap((group) => scheduleCues(group.requests, { markers: group.markers, durationMs })),
  );
  const cues: PreparedCue[] = [];
  const issues: PlanIssue[] = [];
  for (const group of groups.value) {
    const moved = afterHook(group, endMs);
    if (moved.issue !== undefined) issues.push(moved.issue);
    const prepared = scheduleGroup(moved.group, durationMs);
    if (!prepared.ok) return prepared;
    cues.push(...prepared.value);
  }
  return ok({ cues, issues });
}
