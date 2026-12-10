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
import {
  drawsTranslation,
  segmentBoundaries,
  sortSegments,
  type TranslationSegment,
} from '../domain/caption-segments.js';
import { BROLL_STYLE_DEFAULTS, type BrollStyle } from '../domain/broll-style.js';
import { formatNumberWords } from '../domain/caption-number-words.js';
import { buildCaptionUnits, type CaptionUnit } from '../domain/caption-units.js';
import { captionScriptIssues } from '../domain/caption-warnings.js';
import { designSizeOf } from '../domain/frame-layout.js';
import type { Size } from '../domain/geometry.js';
import { cueAnchorRules, type CueAnchorRule } from '../domain/slot-baseline.js';
import { bindSlots, readBinderConfigs } from '../domain/slot-binders.js';
import { checkTemplateForBinders } from '../domain/template-check.js';
import type { StyleFiles } from '../ports/style-source.port.js';
import { hookBrollIssues, hookEndOf, hookVisualIssues } from './hook-overlaps.js';
import { prepareBoundCues, styleBindInput, type PreparedCue } from './prepare-cues.js';

/** Everything the render needs that does not depend on pixels or fonts. */
export interface PreparedRender {
  readonly timeline: Timeline;
  /**
   * Empty when captions are off or no word is kept. Pages are built later, with the real
   * fonts (`layoutCaptions`), so a line never outgrows the safe box.
   */
  readonly captionUnits: readonly CaptionUnit[];
  /**
   * Translation segments sorted by `startWord`, for the pages built later. Empty unless the
   * translation is drawn (captions on, a translation, `show` not false): then nothing changes.
   */
  readonly translationSegments: readonly TranslationSegment[];
  /** Output ms of the hard cuts, ascending: a caption page never crosses one. */
  readonly captionBreaksMs: readonly number[];
  /** Transcript words analysis marked as fillers: never auto-highlighted. */
  readonly fillerWords: readonly number[];
  readonly cues: readonly PreparedCue[];
  /** Slots placed from the head (`x-reelsmith.placement`); empty keeps every cue as designed. */
  readonly anchorRules: readonly CueAnchorRule[];
  /** False when analyze has no person mask: the masked speaker pass is skipped. */
  readonly maskReady: boolean;
  /** The style's B-roll look (broll.json), or the built-in defaults when it has none. */
  readonly brollStyle: BrollStyle;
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

function prepareCues(style: StyleFiles, input: { plan: EditPlan; analysis: Analysis }) {
  const configs = readBinderConfigs(style.slotSchema);
  if (!configs.ok) return configs;
  const [problem] = checkTemplateForBinders(style.template, configs.value);
  if (problem !== undefined) return err(problem);
  const anchorRules = cueAnchorRules(configs.value, style.template);
  if (!anchorRules.ok) return anchorRules;
  const timeline = buildTimeline(input.plan, input.analysis);
  const bound = bindSlots(styleBindInput({ ...input, style, timeline }), configs.value);
  const failure = issuesToError(bound.issues.filter((issue) => issue.severity === 'error'));
  if (failure !== undefined) return err(failure);
  const context = { style, durationMs: timeline.durationMs };
  const cues = prepareBoundCues(configs.value, bound.cues, context);
  if (!cues.ok) return cues;
  const endMs = hookEndOf(cues.value.cues);
  const visuals = hookVisualIssues(input.plan, timeline, endMs);
  const broll = hookBrollIssues(input.plan, timeline, endMs);
  const issues = [...bound.issues, ...cues.value.issues, ...visuals, ...broll];
  return ok({ timeline, cues: cues.value.cues, anchorRules: anchorRules.value, issues });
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

/** The translation segments in word order, when the plan draws a translation; else none. */
function drawnSegments(plan: EditPlan): readonly TranslationSegment[] {
  const { translation } = plan.captions;
  if (translation === undefined || !drawsTranslation(plan.captions)) return [];
  return sortSegments(translation.segments);
}

/** Output ms where one kept stretch of the clip ends and the next begins. */
function cutBreaksMs(timeline: Timeline): number[] {
  return timeline.segments.slice(1).map((segment) => segment.outputStartMs);
}

/** Words the plan set by hand (an override, or a replace rule that changed the text). */
function manualWords(plan: EditPlan, analysis: Analysis, timeline: Timeline): Set<number> {
  const spoken = new Map(analysis.transcript.words.map((word) => [word.i, word.text]));
  const changed = timeline.words.filter((word) => spoken.get(word.i) !== word.text);
  const overrides = plan.captions.overrides.map((override) => override.word);
  return new Set([...overrides, ...changed.map((word) => word.i)]);
}

/** The caption units, with spoken numbers shown as numerals; none when captions are off. */
function captionUnitsOf(plan: EditPlan, analysis: Analysis, timeline: Timeline) {
  if (!plan.captions.enabled) return [];
  const words = formatNumberWords({
    words: timeline.words,
    language: analysis.transcript.language,
    manual: manualWords(plan, analysis, timeline),
    breaksMs: cutBreaksMs(timeline),
  });
  return buildCaptionUnits(words, segmentBoundaries(drawnSegments(plan)));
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
  const { timeline } = cues.value;
  const units = captionUnitsOf(plan, analysis, timeline);
  const fillers = analysis.transcript.words.filter((word) => word.filler);
  return ok({
    timeline,
    captionUnits: units,
    translationSegments: drawnSegments(plan),
    captionBreaksMs: cutBreaksMs(timeline),
    fillerWords: fillers.map((word) => word.i),
    cues: cues.value.cues,
    anchorRules: cues.value.anchorRules,
    maskReady: analysis.masks.person === 'ready',
    brollStyle: style.broll ?? BROLL_STYLE_DEFAULTS,
    designSize: designSizeOf(style.template, canvasSize('9:16')),
    issues: [...cues.value.issues, ...captionScriptIssues(units), ...maskIssue(analysis)],
  });
}
