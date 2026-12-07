import { err, ok, type EngineError, type PlanIssue, type Result } from '@reelsmith/schema';
import { layoutCaptionPage, shownText, type CaptionLayout } from '../domain/caption-layout.js';
import type { CaptionLook } from '../domain/caption-paint.js';
import type { Rect } from '../domain/geometry.js';
import { captionGlyphIssues } from '../domain/caption-warnings.js';
import { planCueFonts, type CueFontSource } from '../domain/lottie-fonts.js';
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

export function loadCues(
  painter: LayerPainter,
  prepared: PreparedRender,
  place: { readonly files: FontFiles; readonly dest: Rect },
): Result<PassCue[], EngineError> {
  const { files, dest } = place;
  const styleNames = new Set(files.style.keys());
  const cues: PassCue[] = [];
  for (const cue of prepared.cues) {
    const plan = planCueFonts(cue.lottie, styleNames);
    const fonts = cueFonts(plan.fonts, files);
    const animation = painter.loadCue({ lottie: plan.lottie, fonts, dest });
    if (!animation.ok) return err(animation.error);
    cues.push({ key: cue.key, schedule: cue.schedule, animation: animation.value });
  }
  return ok(cues);
}

export interface CaptionSetup {
  readonly layouts: readonly CaptionLayout[];
  readonly issues: readonly PlanIssue[];
}

/** Lays out every caption page with the real fonts and collects the caption warnings. */
export function layoutCaptions(
  painter: LayerPainter,
  prepared: PreparedRender,
  look: CaptionLook,
): CaptionSetup {
  const { uppercase } = look;
  const options = {
    maxWidth: look.safeBox.width,
    fontPx: look.fontPx,
    minFontPx: look.minFontPx,
    uppercase,
  };
  const layouts = prepared.captionPages.map((page) =>
    layoutCaptionPage(page, painter.measurer, options),
  );
  const glyphs = captionGlyphIssues(prepared.captionUnits, (text) =>
    painter.missingGlyphs(shownText(text, uppercase)),
  );
  return { layouts, issues: [...layouts.flatMap((layout) => layout.issues), ...glyphs] };
}
