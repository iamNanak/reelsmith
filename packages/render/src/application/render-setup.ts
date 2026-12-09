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
import { planCueFonts, type CueFontSource } from '../domain/lottie-fonts.js';
import { fitSlotText, type TextFitRule, type TextOverflow } from '../domain/text-fit.js';
import type { BundledFont, FontRole } from '../ports/font-provider.port.js';
import type { LayerPainter } from '../ports/layer-painter.port.js';
import type { PassCue } from './frame-passes.js';
import type { PreparedRender } from './prepare-render.js';

/** Turns the prepared render into things the painter can draw: loaded cues and page layouts. */
export interface FontFiles {
  readonly bundled: readonly BundledFont[];
  readonly style: ReadonlyMap<string, Uint8Array>;
}

function fontBytes(source: CueFontSource, files: FontFiles): Uint8Array | undefined {
  const role: FontRole = source.from === 'bundled' ? source.role : 'latin';
  const bundled = files.bundled.find((font) => font.role === role)?.bytes;
  return source.from === 'style' ? (files.style.get(source.name) ?? bundled) : bundled;
}

function cueFonts(sources: Readonly<Record<string, CueFontSource>>, files: FontFiles) {
  const fonts: Record<string, Uint8Array> = {};
  for (const [name, source] of Object.entries(sources)) {
    const bytes = fontBytes(source, files);
    if (bytes !== undefined) fonts[name] = bytes;
  }
  return fonts;
}

/** The cues to load and the fit rule of each slot text layer (by layer name). */
export interface CueJob {
  readonly cues: PreparedRender['cues'];
  readonly fitRules: Readonly<Record<string, TextFitRule>>;
  /** The template's design canvas: the fit works in its pixels and minimum text size. */
  readonly designSize: Size;
}

export interface CueSetup {
  readonly cues: PassCue[];
  /** CUE_TEXT_OVERFLOW warnings. */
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
    measure: ({ text, fontName, sizePx }) => {
      const bytes = context.fonts[fontName];
      if (bytes === undefined) return 0;
      return painter.measureCueText({ text, sizePx, font: { name: fontName, bytes } });
    },
  });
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
  const styleNames = new Set(files.style.keys());
  const cues: PassCue[] = [];
  const issues: PlanIssue[] = [];
  for (const cue of job.cues) {
    const plan = planCueFonts(cue.lottie, styleNames);
    const fonts = cueFonts(plan.fonts, files);
    const fitted = fitCue(painter, plan.lottie, { job, fonts });
    issues.push(...fitted.overflows.map((overflow) => overflowIssue(cue, overflow)));
    const dest = cueDest(place, cue.key);
    const animation = painter.loadCue({ lottie: fitted.lottie, fonts, dest });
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
