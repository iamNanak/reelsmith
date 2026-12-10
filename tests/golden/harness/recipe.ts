// Golden recipes: reference edits written by word text, resolved into an EditPlan on every run.
import {
  buildTimeline,
  CanvasSchema,
  checkPlanAgainstAnalysis,
  err,
  IdSchema,
  MusicSchema,
  ok,
  parseEditPlan,
  resolveAnchor,
  type Analysis,
  type Cut,
  type EditPlan,
  type PlanIssue,
  type Result,
  type WordAnchor,
} from '@reelsmith/schema';
import { z } from 'zod';
import { RecipeBrollSchema, resolveBroll } from './recipe-broll.js';
import { hookSlot, PhraseRefSchema, RecipeHookSchema } from './recipe-hook.js';
import { findPhrase, type PhraseRef } from './recipe-words.js';

const TranslationSchema = z.strictObject({
  lang: z.string().min(2),
  /** Each segment covers the words from the start of `from` to the end of `to`. */
  segments: z
    .array(z.strictObject({ from: PhraseRefSchema, to: PhraseRefSchema, text: z.string().min(1) }))
    .min(1),
});

/** `recipes/<clip>.<style>.recipe.json`, or `<clip>.<style>.<variant>.recipe.json` */
export const RecipeSchema = z.strictObject({
  clip: z.string().min(1),
  style: IdSchema,
  /** Passed to analyze (e.g. "hi"); left out, whisper detects the language. */
  language: z.string().min(2).optional(),
  canvases: z.array(CanvasSchema).min(1),
  /** Keep only the source before this time: becomes a `manual` cut to the end. */
  trimToMs: z.number().int().positive().optional(),
  cuts: z.enum(['suggested', 'none']),
  emphasis: z.array(PhraseRefSchema).default([]),
  featured: z.array(PhraseRefSchema.extend({ id: IdSchema })).default([]),
  music: MusicSchema.optional(),
  /** Becomes `plan.captions.preset`; left out, the style's default preset applies. */
  captionPreset: IdSchema.optional(),
  /** Becomes `plan.captions.translation` (second caption line), resolved to word indexes. */
  translation: TranslationSchema.optional(),
  /** Becomes `plan.style.slots.hook` (decision 0013). */
  hook: RecipeHookSchema.optional(),
  /** Becomes `plan.broll` (decision 0014): golden fixture pictures over chosen words. */
  broll: z.array(RecipeBrollSchema).min(1).optional(),
});

export type Recipe = z.output<typeof RecipeSchema>;

export interface ResolveOptions {
  /** Where the run's generated B-roll pictures are; needed only when the recipe has `broll`. */
  readonly brollDir?: string;
}

export const TRIM_CUT_ID = 'trim-end';

/** Suggested (or no) cuts, plus the trim. A suggested cut that crosses the trim point joins the trim. */
function planCuts(recipe: Recipe, analysis: Analysis): Cut[] {
  const base = recipe.cuts === 'suggested' ? analysis.suggestedCuts : [];
  const { durationMs } = analysis.media;
  const trimToMs = recipe.trimToMs ?? durationMs;
  if (trimToMs >= durationMs) return base.map((cut) => ({ ...cut, range: { ...cut.range } }));
  const crossing = base.filter((cut) => cut.range.endMs > trimToMs);
  const startMs = Math.min(trimToMs, ...crossing.map((cut) => cut.range.startMs));
  const kept = base.filter((cut) => cut.range.endMs <= trimToMs && cut.range.startMs < startMs);
  const trim: Cut = { id: TRIM_CUT_ID, range: { startMs, endMs: durationMs }, reason: 'manual' };
  return [...kept.map((cut) => ({ ...cut, range: { ...cut.range } })), trim];
}

interface Found<T> {
  readonly values: T[];
  readonly errors: string[];
}

function findAll<R extends PhraseRef, T>(
  analysis: Analysis,
  refs: readonly R[],
  toValue: (anchor: WordAnchor, ref: R) => T,
): Found<T> {
  const found: Found<T> = { values: [], errors: [] };
  for (const ref of refs) {
    const anchor = findPhrase(analysis.transcript.words, ref);
    if (anchor.ok) found.values.push(toValue(anchor.value, ref));
    else found.errors.push(anchor.error);
  }
  return found;
}

function wordIndexes(anchor: WordAnchor): number[] {
  const count = anchor.endWord - anchor.startWord + 1;
  return Array.from({ length: count }, (_, offset) => anchor.startWord + offset);
}

function formatIssue(issue: PlanIssue): string {
  return `${issue.code} at ${issue.path === '' ? 'plan' : issue.path}: ${issue.message}`;
}

type Translation = NonNullable<Recipe['translation']>;

function resolveTranslation(analysis: Analysis, translation: Translation) {
  const found = translation.segments.map((segment) => {
    const from = findPhrase(analysis.transcript.words, segment.from);
    const to = findPhrase(analysis.transcript.words, segment.to);
    return { segment, from, to };
  });
  const errors = found.flatMap(({ from, to }) => [
    ...(from.ok ? [] : [from.error]),
    ...(to.ok ? [] : [to.error]),
  ]);
  const segments = found.flatMap(({ segment, from, to }) =>
    from.ok && to.ok
      ? [{ startWord: from.value.startWord, endWord: to.value.endWord, text: segment.text }]
      : [],
  );
  return { value: { lang: translation.lang, segments }, errors };
}

/** The recipe's word references resolved against the transcript, with every lookup error. */
function resolveParts(recipe: Recipe, analysis: Analysis, options: ResolveOptions) {
  const emphasis = findAll(analysis, recipe.emphasis, wordIndexes);
  const featured = findAll(analysis, recipe.featured, (anchor, ref) => ({ id: ref.id, anchor }));
  const translation =
    recipe.translation === undefined ? undefined : resolveTranslation(analysis, recipe.translation);
  const hook =
    recipe.hook === undefined ? undefined : hookSlot(recipe.hook, analysis.transcript.words);
  const broll = resolveBroll(recipe.broll, {
    words: analysis.transcript.words,
    brollDir: options.brollDir,
  });
  const errors = [
    ...emphasis.errors,
    ...(broll.ok ? [] : broll.error),
    ...featured.errors,
    ...(translation?.errors ?? []),
    ...(hook?.ok === false ? [hook.error] : []),
  ];
  return {
    emphasis,
    featured,
    translation,
    hook,
    broll: broll.ok ? broll.value : undefined,
    errors,
  };
}

type Parts = ReturnType<typeof resolveParts>;

function planCaptions(recipe: Recipe, parts: Parts) {
  return {
    enabled: true,
    emphasis: [...new Set(parts.emphasis.values.flat())].sort((a, b) => a - b),
    overrides: [],
    ...(recipe.captionPreset === undefined ? {} : { preset: recipe.captionPreset }),
    ...(parts.translation === undefined ? {} : { translation: parts.translation.value }),
  };
}

function planSlots(parts: Parts) {
  return {
    ...(parts.featured.values.length === 0 ? {} : { featured: parts.featured.values }),
    ...(parts.hook?.ok === true ? { hook: parts.hook.value } : {}),
  };
}

function buildPlan(
  recipe: Recipe,
  analysis: Analysis,
  options: ResolveOptions,
): Result<unknown, string[]> {
  const parts = resolveParts(recipe, analysis, options);
  if (parts.errors.length > 0) return err(parts.errors);
  return ok({
    version: 1,
    source: { kind: 'clip', path: analysis.media.path, analysisId: analysis.id },
    canvases: recipe.canvases,
    cuts: planCuts(recipe, analysis),
    captions: planCaptions(recipe, parts),
    style: { id: recipe.style, slots: planSlots(parts) },
    audio: recipe.music === undefined ? {} : { music: recipe.music },
    ...(parts.broll === undefined ? {} : { broll: parts.broll }),
  });
}

/** Featured words must survive the cuts, or the style cue would silently never show. */
function cutFeatured(recipe: Recipe, plan: EditPlan, analysis: Analysis): string[] {
  const timeline = buildTimeline(plan, analysis);
  return findAll(analysis, recipe.featured, (anchor, ref) => ({ anchor, ref })).values.flatMap(
    ({ anchor, ref }) =>
      resolveAnchor(timeline, anchor) === undefined
        ? [`featured word "${ref.text}" (nth ${String(ref.nth)}) is removed by the cuts`]
        : [],
  );
}

/**
 * Turns a recipe into a plan for this analysis. Fails with readable messages when a word is
 * missing or the plan has errors (warnings are allowed).
 */
export function resolveRecipe(
  recipe: Recipe,
  analysis: Analysis,
  options: ResolveOptions = {},
): Result<EditPlan, string[]> {
  const draft = buildPlan(recipe, analysis, options);
  if (!draft.ok) return draft;
  const parsed = parseEditPlan(draft.value);
  if (!parsed.ok) return err(parsed.error.map(formatIssue));
  const errors = [
    ...checkPlanAgainstAnalysis(parsed.value, analysis)
      .filter((issue) => issue.severity === 'error')
      .map(formatIssue),
    ...cutFeatured(recipe, parsed.value, analysis),
  ];
  return errors.length === 0 ? ok(parsed.value) : err(errors);
}
