import { err, ok, resolveAnchor, type PlanIssue, type Result } from '@reelsmith/schema';
import type { AnchorContext } from './slot-anchors.js';
import type { HookPreset } from './hook-presets.js';

/**
 * When the hook card's hold ends, in output ms (decision 0013). The card starts at 0 ms; the
 * hold ends when `untilWord` ends (it resolves through the timeline, so it survives cuts), or
 * after the preset's `defaultMs`. That end is kept between `minMs` and `maxMs` and then within
 * the reel; each clamp is a warning, never a failure. `hook.out` plays after the end and is cut
 * by the reel's end (cue-schedule.ts).
 */
export interface HookSpan {
  readonly endMs: number;
  readonly issues: readonly PlanIssue[];
}

function warning(code: string, path: string, text: { message: string; hint: string }): PlanIssue {
  return { severity: 'warning', code, path, ...text };
}

function wordEnd(
  untilWord: number,
  context: AnchorContext,
  path: string,
): Result<number, PlanIssue> {
  if (untilWord >= context.wordCount) {
    return err({
      severity: 'error',
      code: 'SLOT_ANCHOR_UNKNOWN_WORD',
      path,
      message: `Word ${String(untilWord)} does not exist; the transcript has ${String(context.wordCount)} words.`,
    });
  }
  const range = resolveAnchor(context.timeline, { startWord: untilWord, endWord: untilWord });
  if (range !== undefined) return ok(range.endMs);
  return err({
    severity: 'error',
    code: 'HOOK_END_WORD_CUT',
    path,
    message: `Word ${String(untilWord)} is inside a cut, so the hook card could never end on it.`,
    hint: 'End the hook on a kept word, or remove the cut.',
  });
}

function clampToPreset(endMs: number, preset: HookPreset, path: string): HookSpan {
  if (endMs > preset.maxMs) {
    const message = `The hook card would stay ${String(Math.round(endMs))} ms; it is cut to the preset's ${String(preset.maxMs)} ms.`;
    const hint = 'End the hook on an earlier word.';
    return { endMs: preset.maxMs, issues: [warning('HOOK_TOO_LONG', path, { message, hint })] };
  }
  if (endMs < preset.minMs) {
    const message = `The hook card would stay only ${String(Math.round(endMs))} ms; it is held to the preset's ${String(preset.minMs)} ms.`;
    const hint = 'End the hook on a later word.';
    return { endMs: preset.minMs, issues: [warning('HOOK_TOO_SHORT', path, { message, hint })] };
  }
  return { endMs, issues: [] };
}

function clampToReel(span: HookSpan, reelMs: number, path: string): HookSpan {
  if (span.endMs <= reelMs) return span;
  const message = `The reel is ${String(Math.round(reelMs))} ms long, shorter than the ${String(Math.round(span.endMs))} ms hook card, so the card ends with the reel.`;
  const hint = 'Use a shorter hook or a longer reel.';
  const issue = warning('HOOK_LONGER_THAN_REEL', path, { message, hint });
  return { endMs: Math.max(0, reelMs), issues: [...span.issues, issue] };
}

export function hookSpan(
  input: { untilWord?: number; preset: HookPreset; base: string },
  context: AnchorContext,
): Result<HookSpan, PlanIssue> {
  const { untilWord, preset, base } = input;
  const path = untilWord === undefined ? base : `${base}.untilWord`;
  const end = untilWord === undefined ? ok(preset.defaultMs) : wordEnd(untilWord, context, path);
  if (!end.ok) return end;
  const clamped = clampToPreset(end.value, preset, path);
  return ok(clampToReel(clamped, context.timeline.durationMs, path));
}
