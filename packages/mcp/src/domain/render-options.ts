import {
  buildTimeline,
  type Analysis,
  type EditPlan,
  type PlanIssue,
  type TimeRange,
} from '@reelsmith/schema';
import { findCensoredWords, maskWord, type CensorList } from './censor-words.js';
import { canonicalJson } from './plan-input.js';

export type EnhanceLevel = 'off' | 'light' | 'standard' | 'strong';
export type CensorMode = 'bleep' | 'mute';

/** How `render` treats the sound, on top of the plan (the plan schema has no field for it). */
export interface RenderOptions {
  readonly enhance?: EnhanceLevel;
  readonly censor?: CensorList & { readonly mode: CensorMode };
}

/** What encode does to the speech: encode's `VoiceSpec`. */
export interface VoiceRequest {
  readonly enhance?: Exclude<EnhanceLevel, 'off'>;
  readonly censor?: { readonly mode: CensorMode; readonly ranges: readonly TimeRange[] };
}

/** What the render did to the sound, for the reply. */
export interface VoiceSummary {
  readonly enhance?: Exclude<EnhanceLevel, 'off'>;
  readonly censor?: {
    readonly mode: CensorMode;
    readonly words: readonly { readonly word: number; readonly text: string }[];
  };
}

export interface AppliedOptions {
  /** The plan with censored words masked in the captions (the stored plan is unchanged). */
  readonly plan: EditPlan;
  readonly voice?: VoiceRequest;
  readonly summary?: VoiceSummary;
  readonly warnings: readonly PlanIssue[];
}

export function hasRenderOptions(options: RenderOptions): boolean {
  return (
    (options.enhance !== undefined && options.enhance !== 'off') || options.censor !== undefined
  );
}

/** The plan alone without options, so jobs saved before options existed are still reused. */
export function renderJobKey(planId: string, options: RenderOptions): string {
  return hasRenderOptions(options) ? `${planId} ${canonicalJson(options)}` : planId;
}

interface Censored {
  readonly plan: EditPlan;
  readonly ranges: TimeRange[];
  readonly words: { word: number; text: string }[];
}

/** Matches what each kept word shows (its override, else the transcript) and masks it. */
function censorWords(plan: EditPlan, analysis: Analysis, list: CensorList): Censored {
  const overrides = new Map(plan.captions.overrides.map((o) => [o.word, o.text]));
  const kept = buildTimeline(plan, analysis).words.map((word) => ({
    i: word.i,
    text: overrides.get(word.i) ?? analysis.transcript.words[word.i]?.text ?? word.text,
  }));
  const hits = new Set(findCensoredWords(kept, list));
  const words = kept
    .filter((word) => hits.has(word.i))
    .map((word) => ({ word: word.i, text: maskWord(word.text) }));
  const ranges = words.flatMap((w) => analysis.transcript.words[w.word]?.range ?? []);
  if (words.length === 0) return { plan, ranges, words };
  const masked = new Map(words.map((w) => [w.word, w.text]));
  const others = plan.captions.overrides.filter((o) => !masked.has(o.word));
  const added = words.map((w) => ({ word: w.word, text: w.text }));
  const captions = { ...plan.captions, overrides: [...others, ...added] };
  return { plan: { ...plan, captions }, ranges, words };
}

const NO_MATCH: PlanIssue = {
  severity: 'warning',
  code: 'CENSOR_NO_MATCH',
  path: 'censor.words',
  message: 'No kept word matches the censor list, so nothing was bleeped or masked.',
  hint: 'Check the spelling against the transcript (one word per entry; end it with * to match every word that starts with it, e.g. "act*").',
};

function censorFor(req: {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly options: RenderOptions;
}): { hidden?: Censored; warnings: PlanIssue[] } {
  const list = req.options.censor;
  if (list === undefined) return { warnings: [] };
  const censored = censorWords(req.plan, req.analysis, list);
  return censored.words.length === 0
    ? { warnings: [NO_MATCH] }
    : { hidden: censored, warnings: [] };
}

/** Turns the render options into encode's voice request and a caption-masked plan. Pure. */
export function applyRenderOptions(req: {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly options: RenderOptions;
}): AppliedOptions {
  const level = req.options.enhance;
  const enhance = level === undefined || level === 'off' ? {} : { enhance: level };
  const { hidden, warnings } = censorFor(req);
  const mode = req.options.censor?.mode ?? 'bleep';
  if (hidden === undefined) {
    const voice = 'enhance' in enhance ? { voice: enhance, summary: enhance } : {};
    return { plan: req.plan, ...voice, warnings };
  }
  return {
    plan: hidden.plan,
    voice: { ...enhance, censor: { mode, ranges: hidden.ranges } },
    summary: { ...enhance, censor: { mode, words: hidden.words } },
    warnings,
  };
}
