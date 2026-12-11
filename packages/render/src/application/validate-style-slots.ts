import {
  buildTimeline,
  closestKey,
  hasErrors,
  ok,
  type Result,
  type Analysis,
  type EditPlan,
  type EngineError,
  type PlanIssue,
} from '@reelsmith/schema';
import { DEFAULT_CAPTION_DESIGN, type CaptionDesign } from '../domain/caption-paint.js';
import type { BinderConfig } from '../domain/binder.js';
import { drawsTranslation } from '../domain/caption-segments.js';
import { bindSlots, readBinderConfigs } from '../domain/slot-binders.js';
import { checkTemplateForBinders } from '../domain/template-check.js';
import type { SlotSchemaValidator } from '../ports/slot-schema-validator.port.js';
import type { StyleFiles, StyleSource } from '../ports/style-source.port.js';
import { styleBindInput } from './prepare-cues.js';
import { resolveStyleCaptionDesign } from './resolve-caption-design.js';
import { hookCheckIssues, hookSlotIssue, type HookTextMeasure } from './validate-hook.js';
import { drawnTranslationIssues, hiddenTranslation } from './validate-caption-translation.js';

export interface ValidateStyleSlotsDeps {
  readonly styles: StyleSource;
  readonly validator: SlotSchemaValidator;
  /** The design for a style without captions.json, as render uses; the default when absent. */
  readonly captionDesign?: CaptionDesign;
  /**
   * Measures the hook card's text in its real font, so HOOK_TEXT_OVERFLOW shows in plan_edit
   * (a warning in v1, like render's). Without it, overflow is reported by render only.
   */
  readonly hookText?: HookTextMeasure;
}

export type ValidateStyleSlots = (plan: EditPlan, analysis: Analysis) => Promise<PlanIssue[]>;

/** A problem with the style itself (not the plan's slots), reported at `style.id`. */
function styleIssue(error: EngineError): PlanIssue {
  const issue: PlanIssue = {
    severity: 'error',
    code: error.code,
    path: 'style.id',
    message: error.message,
  };
  return error.hint === undefined ? issue : { ...issue, hint: error.hint };
}

function unknownStyle(id: string, known: readonly string[]): PlanIssue {
  const guess = closestKey(id, known);
  return {
    severity: 'error',
    code: 'STYLE_UNKNOWN',
    path: 'style.id',
    message: `There is no style "${id}".`,
    hint:
      guess === undefined
        ? `Available styles: ${known.join(', ') || 'none'}.`
        : `Did you mean \`${guess}\`?`,
  };
}

/** What a preset does with emphasis words alone; undefined when it reads well without any. */
function emphasisLook(design: CaptionDesign): string | undefined {
  if (design.highlight.kind === 'keyword') return 'highlights keywords';
  if (design.emphasisGradient !== undefined) return 'fills emphasis words with a gradient';
  return design.emphasisScale === undefined ? undefined : 'draws emphasis words bigger';
}

function keywordWithoutEmphasis(look: string): PlanIssue {
  return {
    severity: 'warning',
    code: 'CAPTION_KEYWORD_NO_EMPHASIS',
    path: 'captions.emphasis',
    message: `The caption preset ${look}, but captions.emphasis marks none.`,
    hint: 'Add the word indexes to highlight to captions.emphasis, or pick another preset.',
  };
}

/** The plan's caption preset and tweaks against the style, as render resolves them. */
function captionIssues(plan: EditPlan, style: StyleFiles, fallback: CaptionDesign): PlanIssue[] {
  const { captions } = plan;
  if (!captions.enabled) return hiddenTranslation(captions);
  const bilingual = drawsTranslation(captions);
  const resolved = resolveStyleCaptionDesign(style, fallback, { ...captions, bilingual });
  const { design } = resolved;
  const look = captions.emphasis.length === 0 ? emphasisLook(design) : undefined;
  const translation = bilingual ? drawnTranslationIssues({ captions, style, design }) : [];
  return [...resolved.issues, ...(look ? [keywordWithoutEmphasis(look)] : []), ...translation];
}

/** Shape problems (slots.schema.json), with a hook on a style without one as SLOT_INVALID. */
function shapeIssues(
  deps: ValidateStyleSlotsDeps,
  input: { plan: EditPlan; style: StyleFiles; configs: readonly BinderConfig[] | undefined },
): Result<PlanIssue[], EngineError> {
  const { plan, style, configs } = input;
  const shape = deps.validator.validate(style.slotSchema, plan.style.slots);
  if (!shape.ok) return shape;
  const noHook =
    configs === undefined ? undefined : hookSlotIssue(plan.style.slots, configs, style.id);
  if (noHook === undefined) return shape;
  return ok([noHook, ...shape.value.filter((issue) => issue.path !== noHook.path)]);
}

/** The slot checks: shape, then the template, anchors and the hook card once it is right. */
async function slotIssues(
  deps: ValidateStyleSlotsDeps,
  input: { plan: EditPlan; analysis: Analysis; style: StyleFiles },
): Promise<PlanIssue[]> {
  const { plan, analysis, style } = input;
  const configs = readBinderConfigs(style.slotSchema);
  const shape = shapeIssues(deps, { plan, style, configs: configs.ok ? configs.value : undefined });
  if (!shape.ok) return [styleIssue(shape.error)];
  if (shape.value.length > 0) return shape.value;
  if (!configs.ok) return [styleIssue(configs.error)];
  const templateIssues = checkTemplateForBinders(style.template, configs.value).map(styleIssue);
  const timeline = buildTimeline(plan, analysis);
  const captionFallback = deps.captionDesign ?? DEFAULT_CAPTION_DESIGN;
  const bindInput = styleBindInput({ plan, analysis, style, timeline, captionFallback });
  const bound = bindSlots(bindInput, configs.value);
  const issues = [...templateIssues, ...bound.issues];
  if (hasErrors(issues)) return issues;
  const check = { plan, timeline, style, configs: configs.value, cues: bound.cues };
  return [...issues, ...(await hookCheckIssues(check, deps.hookText))];
}

/**
 * Checks `plan.style` against its style folder, all at once so the agent can fix everything in
 * one go: the style exists, slots match slots.schema.json, the template has what the binders
 * need, every anchor points at kept words (via buildTimeline), and the caption preset and
 * tweaks fit the style (reported even when the slots are wrong), and a translation can be drawn
 * by its preset (validate-caption-translation.ts). Used by plan_edit and render.
 */
export function createValidateStyleSlots(deps: ValidateStyleSlotsDeps): ValidateStyleSlots {
  return async (plan, analysis) => {
    const known = await deps.styles.listStyleIds();
    if (!known.includes(plan.style.id)) return [unknownStyle(plan.style.id, known)];
    const style = await deps.styles.readStyle(plan.style.id);
    if (!style.ok) return [styleIssue(style.error)];
    const fallback = deps.captionDesign ?? DEFAULT_CAPTION_DESIGN;
    const captions = captionIssues(plan, style.value, fallback);
    return [...(await slotIssues(deps, { plan, analysis, style: style.value })), ...captions];
  };
}
