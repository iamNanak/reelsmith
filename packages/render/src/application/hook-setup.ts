import { ok, type EngineError, type PlanIssue, type Result } from '@reelsmith/schema';
import type { HookCue } from '../domain/hook-cue.js';
import { fillHook } from '../domain/hook-fill.js';
import type { HookLines } from '../domain/hook-lines.js';
import { injectSlots } from '../domain/lottie-inject.js';
import type { LayerPainter } from '../ports/layer-painter.port.js';
import { cueMeasurer, planFontsFor, type FontFiles } from './cue-fonts.js';
import type { PreparedCue } from './prepare-cues.js';

/** The hook card's Lottie filled with the real font: lines, plates, one shared size. */
export interface LoadedHookLottie {
  readonly lottie: unknown;
  readonly fonts: Record<string, Uint8Array>;
  /** The lines chosen (their count centres the block, hook-position.ts), size and widths. */
  readonly lines: HookLines;
  /** HOOK_TEXT_OVERFLOW when the text is too wide even at the floor. */
  readonly issues: readonly PlanIssue[];
}

/** Every line layer holding the whole text, so the font choice covers the whole hook. */
function wholeText(hook: HookCue): Record<string, string> {
  const texts: Record<string, string> = {};
  for (let index = 1; index <= hook.maxLines; index += 1)
    texts[`line-${String(index)}`] = hook.text;
  return texts;
}

/**
 * Chooses the hook's fonts for its whole text first (a Devanagari word anywhere switches every
 * line to Noto Sans Devanagari, so lines never mix fonts), then breaks and fills the lines in
 * that font (hook-fill.ts), measured exactly as Skottie will draw them.
 */
export function loadHookLottie(
  painter: Pick<LayerPainter, 'measureCueText'>,
  cue: PreparedCue & { readonly hook: HookCue },
  context: { files: FontFiles; minTextPx: number },
): Result<LoadedHookLottie, EngineError> {
  const prefilled = injectSlots(cue.lottie, { texts: wholeText(cue.hook), colors: {} });
  if (!prefilled.ok) return prefilled;
  const planned = planFontsFor(prefilled.value, context.files);
  const filled = fillHook({
    hook: cue.hook,
    template: cue.template,
    lottie: planned.lottie,
    measure: cueMeasurer(painter, planned.fonts),
    minTextPx: context.minTextPx,
  });
  if (!filled.ok) return filled;
  const { lottie, lines, issues } = filled.value;
  return ok({ lottie, fonts: planned.fonts, lines, issues });
}
