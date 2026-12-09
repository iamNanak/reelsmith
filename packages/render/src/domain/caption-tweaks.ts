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

type Field = 'lines' | 'sizePx' | 'bottomY' | 'pop';

const invalid = (field: string, message: string, hint?: string): PlanIssue => ({
  severity: 'error',
  code: 'CAPTION_TWEAK_INVALID',
  path: field === '' ? 'captions.tweaks' : `captions.tweaks.${field}`,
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
  const next = {
    ...highlight,
    scale: pop.scale ?? highlight.scale,
    ms: pop.ms ?? highlight.ms,
    ...(pop.spacing === undefined ? {} : { spacing: pop.spacing }),
  };
  return { design: { ...design, highlight: next } };
}

interface Step {
  readonly design: CaptionDesign;
  readonly issue?: PlanIssue;
}

interface Fit {
  readonly ok: boolean;
  readonly top: number;
  readonly bottom: number;
}

function fitOf(design: CaptionDesign, ctx: TweakContext): Fit {
  const lineHeightPx = Math.round(design.fontPx * design.lineHeight);
  const room = roomFor(design, { sizePx: design.fontPx, lineHeight: design.lineHeight });
  const { top, bottom } = bottomRange(ctx.designSize, room, lineHeightPx);
  const box = safeBox(ctx.designSize);
  const bottomY = box.y + box.height - design.bottomInsetPx;
  return { ok: bottomY >= top && bottomY <= bottom, top, bottom };
}

/** The preset's highlight, keeping the spacing tweak (spacing never changes the caption's height). */
function withSpacingOf(original: CaptionDesign, design: CaptionDesign): CaptionDesign['highlight'] {
  const { highlight } = design;
  if (original.highlight.kind !== 'pop' || highlight.kind !== 'pop') return original.highlight;
  if (highlight.spacing === undefined) return original.highlight;
  return { ...original.highlight, spacing: highlight.spacing };
}

/** Puts one size-affecting field back to the preset's value. */
function revert(design: CaptionDesign, original: CaptionDesign, field: Field): CaptionDesign {
  if (field === 'sizePx') return { ...design, fontPx: original.fontPx };
  if (field === 'bottomY') return { ...design, bottomInsetPx: original.bottomInsetPx };
  if (field === 'pop') return { ...design, highlight: withSpacingOf(original, design) };
  return { ...design, lines: original.lines };
}

const ROOM_HINT =
  'The combination of tweaks (sizePx, bottomY, lines, pop) does not fit: lower sizePx, move bottomY up, use fewer lines or a smaller pop scale.';

function roomMessage(what: string, design: CaptionDesign, fit: Fit): string {
  const lines = maxLinesOf(design.lines) === 1 ? 'one caption line' : 'two caption lines';
  const range = `${String(fit.top)} to ${String(fit.bottom)}`;
  return `${what} does not fit: ${lines} (with any plate or pop) must sit inside the safe box, so bottomY must be ${range}`;
}

function roomIssue(field: Field, design: CaptionDesign, fit: Fit): PlanIssue {
  return invalid(field, roomMessage(`${field} tweak`, design, fit), ROOM_HINT);
}

function presentFields(tweaks: CaptionTweaks, design: CaptionDesign): Field[] {
  const fields: Field[] = [];
  if (tweaks.sizePx !== undefined) fields.push('sizePx');
  if (tweaks.bottomY !== undefined) fields.push('bottomY');
  if (tweaks.lines !== undefined) fields.push('lines');
  if (tweaks.pop?.scale !== undefined && design.highlight.kind === 'pop') fields.push('pop');
  return fields;
}

/** After all size-affecting tweaks are in, undo them in turn (size, position, lines, pop) until the caption fits. */
function enforceRoom(
  designs: { readonly applied: CaptionDesign; readonly original: CaptionDesign },
  tweaks: CaptionTweaks,
  ctx: TweakContext,
): TweakResult {
  const { original } = designs;
  let design = designs.applied;
  const issues: PlanIssue[] = [];
  for (const field of presentFields(tweaks, design)) {
    const fit = fitOf(design, ctx);
    if (fit.ok) break;
    issues.push(roomIssue(field, design, fit));
    design = revert(design, original, field);
  }
  const last = fitOf(design, ctx);
  if (!last.ok) {
    const message = roomMessage('The caption', design, last);
    issues.push(invalid('', message, ROOM_HINT));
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
