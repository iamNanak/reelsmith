import { engineError, err, ok, type PlanIssue, type Result } from '@reelsmith/schema';
import type { BindInput, BindResult, BinderConfig, BoundCue, SlotBinder } from './binder.js';
import { DEFAULT_CAPTION_DESIGN } from './caption-paint.js';
import { choosePalette, choosePosition, choosePreset, type ChosenPreset } from './hook-choices.js';
import type { HookCue } from './hook-cue.js';
import { forcedLineCount } from './hook-lines.js';
import { readHookSlot, type HookSlot } from './hook-slot.js';
import { hookSpan } from './hook-span.js';
import type { JsonObject } from './lottie-json.js';
import { graphemeCount, hasRtl, scriptsIn } from './scripts.js';

/**
 * The hook card binder (decision 0013): the plan's `style.slots.<slot>` object becomes one cue
 * `hook` from 0 ms, painted in front of the speaker, playing its preset's own Lottie. An absent
 * slot is no hook and no issue (unlike anchored-text). The lines are broken later with the real
 * font (hook-fill.ts); this binder only checks and resolves the agent's choices.
 */
export interface HookConfig extends BinderConfig {
  readonly binder: 'hook';
  readonly ownTemplate: true;
}

/** The hook cue's id, reported in RenderReport.cueEvents. */
const HOOK_CUE_ID = 'hook';

const LINE_BREAKS = /[\r\n]/gu;

type TextProblem = Pick<PlanIssue, 'code' | 'message'> & { readonly hint: string };

/** Text the v1 card cannot draw or hold: too long, too many lines, emoji, right-to-left. */
function textProblems(text: string, chosen: ChosenPreset): TextProblem[] {
  const { maxChars, maxLines } = chosen.preset;
  const problems: TextProblem[] = [];
  const count = graphemeCount(text.replace(LINE_BREAKS, ''));
  if (count > maxChars) {
    const message = `The hook text is ${String(count)} characters; this preset holds ${String(maxChars)}.`;
    problems.push({ code: 'HOOK_TEXT_TOO_LONG', message, hint: 'Shorten the hook text.' });
  }
  const lines = forcedLineCount(text);
  if (lines > maxLines) {
    const message = `The hook text forces ${String(lines)} lines; this preset holds ${String(maxLines)}.`;
    const hint = `Use at most ${String(maxLines - 1)} line breaks (\\n).`;
    problems.push({ code: 'HOOK_TEXT_TOO_LONG', message, hint });
  }
  if (scriptsIn(text).has('emoji')) {
    const message = 'Hook cards cannot draw emoji yet (the Lottie player has no font fallback).';
    problems.push({ code: 'HOOK_TEXT_UNSUPPORTED', message, hint: 'Remove the emoji.' });
  }
  if (hasRtl(text)) {
    const message = 'Hook cards cannot draw right-to-left text (Arabic, Hebrew) yet.';
    const hint = 'Write the hook in another script.';
    problems.push({ code: 'HOOK_RTL_UNSUPPORTED', message, hint });
  }
  return problems;
}

function textIssues(text: string, chosen: ChosenPreset, path: string): PlanIssue[] {
  return textProblems(text, chosen).map((problem) => ({ severity: 'error', path, ...problem }));
}

function settle<T>(result: Result<T, PlanIssue>, issues: PlanIssue[]): T | undefined {
  if (result.ok) return result.value;
  issues.push(result.error);
  return undefined;
}

function hookCue(input: BindInput, chosen: ChosenPreset & { hook: HookSlot }, issues: PlanIssue[]) {
  const { hook } = chosen;
  const base = `style.slots.${HOOK_CUE_ID}`;
  const highlight = input.captionHighlight ?? DEFAULT_CAPTION_DESIGN.highlightColor;
  const palette = settle(choosePalette(chosen, hook, { base, highlight }), issues);
  const position = settle(choosePosition(chosen, hook, base), issues);
  issues.push(...textIssues(hook.text, chosen, `${base}.text`));
  const context = { timeline: input.timeline, wordCount: input.analysis.transcript.words.length };
  const span = settle(hookSpan({ ...hook, preset: chosen.preset, base }, context), issues);
  if (palette === undefined || position === undefined || span === undefined) return undefined;
  issues.push(...span.issues);
  const cue: HookCue = {
    preset: chosen.id,
    text: hook.text,
    palette: palette.name,
    colors: palette.colors,
    position,
    positions: chosen.preset.positions,
    captions: hook.captions ?? chosen.preset.captionsDuringHook,
    maxLines: chosen.preset.maxLines,
    lineStepPx: chosen.preset.lineStepPx,
    ...(hook.image === undefined ? {} : { image: hook.image }),
    ...(hook.count === undefined ? {} : { count: hook.count }),
  };
  return { endMs: span.endMs, cue };
}

/** Rebases issue paths from the default slot name onto the configured one. */
function atSlot(issues: readonly PlanIssue[], slot: string): PlanIssue[] {
  const from = `style.slots.${HOOK_CUE_ID}`;
  const to = `style.slots.${slot}`;
  return issues.map((issue) =>
    issue.path.startsWith(from) ? { ...issue, path: to + issue.path.slice(from.length) } : issue,
  );
}

export function bindHook(input: BindInput, config: HookConfig): BindResult {
  const read = readHookSlot(input.slots, config.slot);
  if (read.hook === undefined) return { cues: [], issues: read.issues };
  const issues: PlanIssue[] = [];
  const chosen = settle(choosePreset(input.hooks, read.hook, `style.slots.${HOOK_CUE_ID}`), issues);
  const made =
    chosen === undefined ? undefined : hookCue(input, { ...chosen, hook: read.hook }, issues);
  const failed = issues.some((issue) => issue.severity === 'error');
  if (made === undefined || failed) return { cues: [], issues: atSlot(issues, config.slot) };
  const bound: BoundCue = {
    id: HOOK_CUE_ID,
    slot: config.slot,
    anchor: { startMs: 0, endMs: made.endMs },
    opening: true,
    texts: {},
    layer: 'front',
    hook: made.cue,
  };
  return { cues: [bound], issues: atSlot(issues, config.slot) };
}

/** Note fields the hook binder sizes and places itself, so a style may not set them. */
const NOT_FOR_HOOKS = ['fitWidthPx', 'minSizePx', 'placement', 'textLayer'];

function readHookConfig(slot: string, property: JsonObject, note: JsonObject) {
  const invalid = (problem: string) =>
    err(engineError('SLOT_SCHEMA_INVALID', `Slot "${slot}" (hook) ${problem}.`));
  if (property.type !== 'object') return invalid('must be "type": "object"');
  const extra = NOT_FOR_HOOKS.find((field) => note[field] !== undefined);
  if (extra !== undefined) return invalid(`cannot set x-reelsmith.${extra}`);
  return ok<HookConfig>({ binder: 'hook', slot, textLayer: 'line-1', ownTemplate: true });
}

export const HOOK_BINDER: SlotBinder<HookConfig> = {
  name: 'hook',
  readConfig: readHookConfig,
  bind: bindHook,
};
