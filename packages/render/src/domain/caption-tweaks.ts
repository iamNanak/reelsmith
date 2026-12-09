import type { CaptionTweaks, PlanIssue } from '@reelsmith/schema';
import { CAPTION_LIMITS, maxLinesOf, type LineRule } from './caption-axes.js';
import { bottomRange } from './caption-look.js';
import type { CaptionDesign } from './caption-paint.js';
import { roomFor } from './caption-presets.js';
import { minTextPx, safeBox, type Size } from './geometry.js';

/**
 * Applies a plan's `captions.tweaks` to a preset's caption design and checks the result
 * (design spec "User tweaks"). A tweak that does not fit is CAPTION_TWEAK_INVALID and that field
 * keeps the preset's value; `pop` on a preset without a pop highlight is CAPTION_TWEAK_IGNORED.
 * Pure.
 */
export interface TweakContext {
  readonly designSize: Size;
}

export interface TweakResult {
  readonly design: CaptionDesign;
  readonly issues: readonly PlanIssue[];
}

type Field = 'lines' | 'sizePx' | 'bottomY';

const invalid = (field: string, message: string, hint?: string): PlanIssue => ({
  severity: 'error',
  code: 'CAPTION_TWEAK_INVALID',
  path: `captions.tweaks.${field}`,
  message,
  ...(hint === undefined ? {} : { hint }),
});

function lineRuleOf(lines: NonNullable<CaptionTweaks['lines']>): LineRule {
  return lines === 'word'
    ? { kind: 'word' }
    : { kind: 'lines', max: lines.max, chars: lines.chars };
}

function sizeInRange(sizePx: number, ctx: TweakContext): boolean {
  return sizePx >= minTextPx(ctx.designSize.height) && sizePx <= CAPTION_LIMITS.maxSizePx;
}

function sizeStep(design: CaptionDesign, sizePx: number, ctx: TweakContext): Step {
  if (sizeInRange(sizePx, ctx)) return { design: { ...design, fontPx: sizePx } };
  const range = `${String(minTextPx(ctx.designSize.height))} to ${String(CAPTION_LIMITS.maxSizePx)}`;
  return { design, issue: invalid('sizePx', `sizePx must be between ${range} (px)`) };
}

function popStep(design: CaptionDesign, pop: NonNullable<CaptionTweaks['pop']>): Step {
  const { highlight } = design;
  if (highlight.kind !== 'pop') {
    const message = 'pop was ignored: the caption preset does not use the pop highlight';
    return {
      design,
      issue: {
        severity: 'warning',
        code: 'CAPTION_TWEAK_IGNORED',
        path: 'captions.tweaks.pop',
        message,
      },
    };
  }
  const next = { ...highlight, scale: pop.scale ?? highlight.scale, ms: pop.ms ?? highlight.ms };
  return { design: { ...design, highlight: next } };
}

interface Step {
  readonly design: CaptionDesign;
  readonly issue?: PlanIssue;
}

function fits(design: CaptionDesign, ctx: TweakContext): boolean {
  const lineHeightPx = Math.round(design.fontPx * design.lineHeight);
  const room = roomFor(design, { sizePx: design.fontPx, lineHeight: design.lineHeight });
  const { top, bottom } = bottomRange(ctx.designSize, room, lineHeightPx);
  const box = safeBox(ctx.designSize);
  const bottomY = box.y + box.height - design.bottomInsetPx;
  return bottomY >= top && bottomY <= bottom;
}

/** Puts one size-affecting field back to the preset's value. */
function revert(design: CaptionDesign, original: CaptionDesign, field: Field): CaptionDesign {
  if (field === 'sizePx') return { ...design, fontPx: original.fontPx };
  if (field === 'bottomY') return { ...design, bottomInsetPx: original.bottomInsetPx };
  return { ...design, lines: original.lines };
}

function roomIssue(field: Field, design: CaptionDesign): PlanIssue {
  const lines = maxLinesOf(design.lines);
  const what = lines === 1 ? 'one caption line' : 'two caption lines';
  const message = `${field} does not fit: ${what} at this size and position would leave the safe box`;
  return invalid(field, message, 'Lower sizePx, move bottomY up, or use fewer lines.');
}

/** After all size-affecting tweaks are in, undo them in turn (size, position, lines) until the caption fits. */
function enforceRoom(
  designs: { readonly applied: CaptionDesign; readonly original: CaptionDesign },
  tweaks: CaptionTweaks,
  ctx: TweakContext,
): TweakResult {
  const { original } = designs;
  let design = designs.applied;
  const issues: PlanIssue[] = [];
  const present: Field[] = (['sizePx', 'bottomY', 'lines'] as const).filter(
    (f) => tweaks[f] !== undefined,
  );
  for (const field of present) {
    if (fits(design, ctx)) break;
    issues.push(roomIssue(field, design));
    design = revert(design, original, field);
  }
  return { design, issues };
}

function withStep(acc: TweakResult, step: Step): TweakResult {
  const issues = step.issue === undefined ? acc.issues : [...acc.issues, step.issue];
  return { design: step.design, issues };
}

function bottomInsetFor(bottomY: number, ctx: TweakContext): number {
  const box = safeBox(ctx.designSize);
  return box.y + box.height - bottomY;
}

export function applyCaptionTweaks(
  design: CaptionDesign,
  tweaks: CaptionTweaks | undefined,
  ctx: TweakContext,
): TweakResult {
  if (tweaks === undefined) return { design, issues: [] };
  let next = design;
  if (tweaks.uppercase !== undefined) next = { ...next, uppercase: tweaks.uppercase };
  if (tweaks.lines !== undefined) next = { ...next, lines: lineRuleOf(tweaks.lines) };
  if (tweaks.bottomY !== undefined) {
    next = { ...next, bottomInsetPx: bottomInsetFor(tweaks.bottomY, ctx) };
  }
  let acc: TweakResult = { design: next, issues: [] };
  const rangeBad = tweaks.sizePx !== undefined && !sizeInRange(tweaks.sizePx, ctx);
  if (tweaks.sizePx !== undefined) acc = withStep(acc, sizeStep(acc.design, tweaks.sizePx, ctx));
  if (tweaks.pop !== undefined) acc = withStep(acc, popStep(acc.design, tweaks.pop));
  const checked = rangeBad ? { ...tweaks, sizePx: undefined } : tweaks;
  const room = enforceRoom({ applied: acc.design, original: design }, checked, ctx);
  return { design: room.design, issues: [...acc.issues, ...room.issues] };
}
