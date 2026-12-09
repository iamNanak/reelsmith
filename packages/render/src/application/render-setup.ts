import { err, ok, type EngineError, type PlanIssue, type Result } from '@reelsmith/schema';
import {
  captionLineFits,
  layoutCaptionPage,
  shownText,
  type CaptionLayout,
} from '../domain/caption-layout.js';
import { buildCaptionPages, type CaptionPage } from '../domain/caption-pages.js';
import type { CaptionLook } from '../domain/caption-paint.js';
import { captionLayoutOptions } from '../domain/caption-spacing.js';
import { minTextPx, type Rect, type Size } from '../domain/geometry.js';
import { captionGlyphIssues } from '../domain/caption-warnings.js';
import { fitSlotText, type TextFitRule, type TextOverflow } from '../domain/text-fit.js';
import type { LayerPainter } from '../ports/layer-painter.port.js';
import { cueMeasurer, planFontsFor, type FontFiles } from './cue-fonts.js';
import type { PassCue } from './frame-passes.js';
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
  /** CUE_TEXT_OVERFLOW and HOOK_TEXT_OVERFLOW warnings. */
  readonly issues: PlanIssue[];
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
  readonly issues: readonly PlanIssue[];
}

/**
 * A cue's Lottie with its fonts chosen and text fitted. The hook card's lines are broken and
 * filled first, in the font the whole hook will use (hook-setup.ts).
 */
function fillCue(
  painter: LayerPainter,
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
  return ok({ lottie: fitted.lottie, fonts, issues: [...planned.value.issues, ...overflows] });
}

/** Where cues are drawn: the design frame on this canvas, moved per cue by `shifts` (y px). */
export interface CuePlace {
  readonly files: FontFiles;
  readonly dest: Rect;
  readonly shifts?: ReadonlyMap<string, number>;
}

function cueDest(place: CuePlace, key: string): Rect {
  const shift = place.shifts?.get(key);
  return shift === undefined ? place.dest : { ...place.dest, y: place.dest.y + shift };
}

export function loadCues(
  painter: LayerPainter,
  job: CueJob,
  place: CuePlace,
): Result<CueSetup, EngineError> {
  const { files } = place;
  const cues: PassCue[] = [];
  const issues: PlanIssue[] = [];
  for (const cue of job.cues) {
    const filled = fillCue(painter, cue, { job, files });
    if (!filled.ok) return filled;
    const { lottie, fonts } = filled.value;
    issues.push(...filled.value.issues);
    const dest = cueDest(place, cue.key);
    const animation = painter.loadCue({ lottie, fonts, dest });
    if (!animation.ok) return err(animation.error);
    cues.push({ key: cue.key, schedule: cue.schedule, animation: animation.value });
  }
  return ok({ cues, issues });
}

export interface CaptionSetup {
  /** Pages and their layouts, index for index. */
  readonly pages: readonly CaptionPage[];
  readonly layouts: readonly CaptionLayout[];
  readonly issues: readonly PlanIssue[];
}

/**
 * Breaks the caption units into pages and lays each out, all with the painter's own measurer,
 * so a line is only ever as wide as the text area (the safe box less any plate padding; the
 * painter draws each piece where layout put it and never wraps; pop spacing `full` widens the
 * word gaps). Collects the caption warnings.
 */
export function layoutCaptions(
  painter: LayerPainter,
  prepared: PreparedRender,
  look: CaptionLook,
): CaptionSetup {
  const { uppercase } = look;
  const options = captionLayoutOptions(look);
  const pages = buildCaptionPages(
    prepared.captionUnits,
    captionLineFits(painter.measurer, options),
    look.lines,
  );
  const layouts = pages.map((page) => layoutCaptionPage(page, painter.measurer, options));
  const glyphs = captionGlyphIssues(prepared.captionUnits, (text) =>
    painter.missingGlyphs(shownText(text, uppercase)),
  );
  return { pages, layouts, issues: [...layouts.flatMap((layout) => layout.issues), ...glyphs] };
}
