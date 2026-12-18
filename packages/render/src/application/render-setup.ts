import { err, ok, type EngineError, type PlanIssue, type Result } from '@reelsmith/schema';
import {
  captionLineFits,
  layoutCaptionPage,
  shownText,
  type CaptionLayout,
} from '../domain/caption-layout.js';
import type { CaptionPage } from '../domain/caption-pages.js';
import { buildSmartPages } from './smart-caption-pages.js';
import type { CaptionLook } from '../domain/caption-paint.js';
import type { TranslationSegment } from '../domain/caption-segments.js';
import { captionLayoutOptions, translationLayoutOptions } from '../domain/caption-spacing.js';
import {
  layoutTranslation,
  translationTooLong,
  type TranslationLayout,
} from '../domain/caption-translation-layout.js';
import { minTextPx, type Rect, type Size } from '../domain/geometry.js';
import { captionGlyphIssues, translationGlyphIssues } from '../domain/caption-warnings.js';
import { fitSlotText, type TextFitRule, type TextOverflow } from '../domain/text-fit.js';
import type { DisplayTextMeasurer } from '../ports/display-list-painter.port.js';
import type { LayerPainter } from '../ports/layer-painter.port.js';
import { cueMeasurer, planFontsFor, type FontFiles } from './cue-fonts.js';
import type { PassCue } from './frame-passes.js';
import { hookHeaderDraw, hookNumberFont, type HookNumberFont } from './hook-header-setup.js';
import type { HookPlacer } from './hook-scene.js';
import type { HookHeaderDraw } from './passes/hook-header-pass.js';
import { loadHookLottie } from './hook-setup.js';
import type { PreparedCue } from './prepare-cues.js';
import type { PreparedRender } from './prepare-render.js';

/** Turns the prepared render into things the painter can draw: loaded cues and page layouts. */
export type { FontFiles } from './cue-fonts.js';

/** The cues to load and the fit rule of each slot text layer (by layer name). */
export interface CueJob {
  readonly cues: PreparedRender['cues'];
  readonly fitRules: Readonly<Record<string, TextFitRule>>;
  /** The template's design canvas: the fit works in its pixels and minimum text size. */
  readonly designSize: Size;
}

export interface CueSetup {
  readonly cues: PassCue[];
  /** CUE_TEXT_OVERFLOW, HOOK_TEXT_OVERFLOW and the hook placement's warnings. */
  readonly issues: PlanIssue[];
  /** The hook's picture and number, placed above its text; absent when it has neither. */
  readonly hookHeader?: HookHeaderDraw;
}

function overflowIssue(cue: CueJob['cues'][number], overflow: TextOverflow): PlanIssue {
  const { slot, id } = cue.schedule;
  return {
    severity: 'warning',
    code: 'CUE_TEXT_OVERFLOW',
    path: `style.slots.${slot}`,
    message: `"${overflow.text}" (${slot} entry ${id}) is too wide for slot:${overflow.layer} even at ${String(Math.round(overflow.sizePx))} px, so it may run past its box.`,
    hint: 'Set a shorter `text` for this entry.',
  };
}

/** Shrinks slot text to its box, measured in the exact font Skottie will use. */
function fitCue(
  painter: LayerPainter,
  lottie: unknown,
  context: { job: CueJob; fonts: Record<string, Uint8Array> },
) {
  return fitSlotText(lottie, {
    rules: context.job.fitRules,
    minTextPx: minTextPx(context.job.designSize.height),
    measure: cueMeasurer(painter, context.fonts),
  });
}

interface FilledCue {
  readonly lottie: unknown;
  readonly fonts: Record<string, Uint8Array>;
  /** The hook card's chosen line count; absent on other cues. */
  readonly lines?: number;
  /** The hook number's font, measured as drawn; absent on other cues. */
  readonly number?: HookNumberFont;
  readonly issues: readonly PlanIssue[];
}

/**
 * A cue's Lottie with its fonts chosen and text fitted. The hook card's lines are broken and
 * filled first, in the font the whole hook will use (hook-setup.ts).
 */
function fillCue(
  painter: LayerPainter & DisplayTextMeasurer,
  cue: PreparedCue,
  context: { job: CueJob; files: FontFiles },
): Result<FilledCue, EngineError> {
  const { job, files } = context;
  const { hook } = cue;
  const minPx = minTextPx(job.designSize.height);
  const planned =
    hook === undefined
      ? ok({ ...planFontsFor(cue.lottie, files), issues: [] })
      : loadHookLottie(painter, { ...cue, hook }, { files, minTextPx: minPx });
  if (!planned.ok) return planned;
  const { fonts } = planned.value;
  const fitted = fitCue(painter, planned.value.lottie, { job, fonts });
  const overflows = fitted.overflows.map((overflow) => overflowIssue(cue, overflow));
  const issues = [...planned.value.issues, ...overflows];
  const lines = 'lines' in planned.value ? { lines: planned.value.lines.lines.length } : {};
  const number = hook === undefined ? {} : { number: hookNumberFont(painter, fonts, files) };
  return ok({ lottie: fitted.lottie, fonts, ...lines, ...number, issues });
}

/**
 * Where cues are drawn: the design frame on this canvas, moved per cue by `shifts` (y px), and
 * the hook card moved by `hook` once its line count is known.
 */
export interface CuePlace {
  readonly files: FontFiles;
  readonly dest: Rect;
  readonly shifts?: ReadonlyMap<string, number>;
  readonly hook?: HookPlacer | undefined;
}

/** The hook card's placement once its line count is known; undefined for other cues. */
function placedHook(place: CuePlace, cue: PreparedCue, filled: FilledCue) {
  const { hook } = place;
  if (hook?.key !== cue.key || filled.lines === undefined) return undefined;
  return hook.place(filled.lines, filled.number?.measure);
}

/**
 * The cue's frame rect, and for the hook card its placement's warnings and its header (the
 * number measured in its own font, so a too-wide number is dropped with a warning).
 */
function cueDest(place: CuePlace, cue: PreparedCue, filled: FilledCue) {
  const shift = place.shifts?.get(cue.key) ?? 0;
  const placed = placedHook(place, cue, filled);
  const y = place.dest.y + shift + (placed?.shiftPx ?? 0);
  const { number } = filled;
  const header = number && hookHeaderDraw(cue, placed?.header, number);
  return { dest: { ...place.dest, y }, issues: placed?.issues ?? [], header };
}

export function loadCues(
  painter: LayerPainter & DisplayTextMeasurer,
  job: CueJob,
  place: CuePlace,
): Result<CueSetup, EngineError> {
  const { files } = place;
  const cues: PassCue[] = [];
  const issues: PlanIssue[] = [];
  let hookHeader: HookHeaderDraw | undefined;
  for (const cue of job.cues) {
    const filled = fillCue(painter, cue, { job, files });
    if (!filled.ok) return filled;
    const { lottie, fonts } = filled.value;
    const { dest, issues: placed, header } = cueDest(place, cue, filled.value);
    hookHeader ??= header;
    issues.push(...filled.value.issues, ...placed);
    const animation = painter.loadCue({ lottie, fonts, dest });
    if (!animation.ok) return err(animation.error);
    const { key, schedule, layer } = cue;
    cues.push({ key, schedule, layer, animation: animation.value });
  }
  return ok({ cues, issues, ...(hookHeader === undefined ? {} : { hookHeader }) });
}

export interface CaptionSetup {
  /** Pages and their layouts, index for index. */
  readonly pages: readonly CaptionPage[];
  readonly layouts: readonly CaptionLayout[];
  /**
   * Each drawn translation segment laid out once (index = `page.translation.segment`); the
   * layouts of its pages share it. Empty when the look draws no translation.
   */
  readonly translations: readonly TranslationLayout[];
  readonly issues: readonly PlanIssue[];
}

/** What layout needs from the prepared render. */
export type CaptionInput = Pick<PreparedRender, 'captionUnits' | 'translationSegments'> &
  Partial<Pick<PreparedRender, 'captionBreaksMs' | 'fillerWords'>>;

/** Whether a segment keeps at least one word in the timeline (a fully cut one never shows). */
function keepsAWord(units: CaptionInput['captionUnits']) {
  const kept = units.flatMap((unit) => unit.words);
  return (segment: TranslationSegment): boolean =>
    kept.some((word) => word >= segment.startWord && word <= segment.endWord);
}

/**
 * The segments laid out with the look's translation design, measured with the translation's
 * own font chain when the painter has one (so layout matches drawing), a warning per overflow
 * and one for characters that chain cannot draw. Every segment is laid out (pages index them by
 * position), but a fully cut segment never shows, so it gets no warning.
 */
function layoutTranslations(painter: LayerPainter, prepared: CaptionInput, look: CaptionLook) {
  const options = translationLayoutOptions(look);
  if (options === undefined) return { translations: [], issues: [] };
  const text = painter.translation ?? painter;
  const segments = prepared.translationSegments;
  const translations = segments.map((segment) =>
    layoutTranslation(segment.text, text.measurer, options),
  );
  const shows = keepsAWord(prepared.captionUnits);
  const tooLong = segments.flatMap((segment, at) =>
    translations[at]?.tooLong === true && shows(segment)
      ? [translationTooLong(segment, options.maxLines)]
      : [],
  );
  const shown = segments.filter(shows).map((segment) => ({
    ...segment,
    text: shownText(segment.text, options.uppercase),
  }));
  const glyphs = translationGlyphIssues(shown, (value) => text.missingGlyphs(value));
  return { translations, issues: [...tooLong, ...glyphs] };
}

/** The page's layout with its segment's translation, when one is laid out. */
function withPageTranslation(
  layout: CaptionLayout,
  page: CaptionPage,
  translations: readonly TranslationLayout[],
): CaptionLayout {
  const segment = page.translation?.segment;
  const translation = segment === undefined ? undefined : translations[segment];
  return translation === undefined ? layout : { ...layout, translation };
}

/**
 * Breaks the caption units into pages and lays each out, all with the painter's own measurer,
 * so a line is only ever as wide as the text area (the safe box less any plate padding; the
 * painter draws each piece where layout put it and never wraps; pop spacing `full` widens the
 * word gaps). Lays out each drawn translation segment once. Collects the caption warnings.
 */
export function layoutCaptions(
  painter: LayerPainter,
  prepared: CaptionInput,
  look: CaptionLook,
): CaptionSetup {
  const { uppercase } = look;
  const options = captionLayoutOptions(look);
  const { pages } = buildSmartPages({
    units: prepared.captionUnits,
    options: {
      fits: captionLineFits(painter.measurer, options),
      rule: look.lines,
      translation: prepared.translationSegments,
    },
    breaksMs: prepared.captionBreaksMs ?? [],
    fillerWords: prepared.fillerWords ?? [],
  });
  const second = layoutTranslations(painter, prepared, look);
  const layouts = pages.map((page) =>
    withPageTranslation(
      layoutCaptionPage(page, painter.measurer, options),
      page,
      second.translations,
    ),
  );
  const glyphs = captionGlyphIssues(prepared.captionUnits, (text) =>
    painter.missingGlyphs(shownText(text, uppercase)),
  );
  const issues = [...layouts.flatMap((layout) => layout.issues), ...second.issues, ...glyphs];
  return { pages, layouts, translations: second.translations, issues };
}
