import { canvasSize, closestKey, type Captions, type PlanIssue } from '@reelsmith/schema';
import type { CaptionDesign } from '../domain/caption-paint.js';
import { implicitPresetSet, type CaptionPresetSet } from '../domain/caption-presets.js';
import { applyCaptionTweaks } from '../domain/caption-tweaks.js';
import { designSizeOf } from '../domain/frame-layout.js';
import type { Size } from '../domain/geometry.js';
import type { StyleFiles } from '../ports/style-source.port.js';

/**
 * The plan's caption choice: a preset of the style and tweaks on top, and whether the reel
 * draws a translation (`bilingual`: captions on, a translation, `show` not false). Only then
 * does the design keep the style's translation block, so a reel without one is laid out,
 * checked and drawn exactly as before.
 */
export type CaptionChoice = Pick<Captions, 'preset' | 'tweaks'> & {
  readonly bilingual?: boolean;
};

export interface CaptionDesignContext {
  /** The design of a style without captions.json (its implicit "default" preset). */
  readonly fallback: CaptionDesign;
  /** The style's design canvas, which tweaks are checked against. */
  readonly designSize: Size;
  /** For messages only. */
  readonly styleId: string;
}

export interface ResolvedCaptionDesign {
  readonly design: CaptionDesign;
  readonly issues: readonly PlanIssue[];
}

function unknownPreset(id: string, set: CaptionPresetSet, styleId: string): PlanIssue {
  const known = [...set.presets.keys()];
  const guess = closestKey(id, known);
  return {
    severity: 'error',
    code: 'CAPTION_PRESET_UNKNOWN',
    path: 'captions.preset',
    message: `There is no caption preset "${id}" in style "${styleId}".`,
    hint: guess === undefined ? `Presets: ${known.join(', ')}.` : `Did you mean \`${guess}\`?`,
  };
}

/** The design without its translation block unless the reel draws a translation. */
function forReel(design: CaptionDesign, bilingual: boolean): CaptionDesign {
  if (bilingual || design.translation === undefined) return design;
  const rest: { -readonly [K in keyof CaptionDesign]: CaptionDesign[K] } = { ...design };
  delete rest.translation;
  return rest;
}

/**
 * The one caption design a render uses, and what is wrong with the plan's choice: the asked-for
 * preset of the style's set (a style without captions.json has only the implicit "default" of
 * `ctx.fallback`), else the set's default, then the plan's tweaks checked on the design canvas.
 * An unknown preset gives the default design and CAPTION_PRESET_UNKNOWN. Validation and render
 * both use this, so they cannot disagree.
 */
export function resolveCaptionDesign(
  styleSet: CaptionPresetSet | undefined,
  choice: CaptionChoice,
  ctx: CaptionDesignContext,
): ResolvedCaptionDesign {
  const { fallback } = ctx;
  const set = styleSet ?? implicitPresetSet(fallback);
  const asked = choice.preset === undefined ? undefined : set.presets.get(choice.preset);
  const preset = asked ?? set.presets.get(set.defaultId);
  const design = forReel(preset?.design ?? fallback, choice.bilingual === true);
  const presetIssues =
    choice.preset !== undefined && asked === undefined
      ? [unknownPreset(choice.preset, set, ctx.styleId)]
      : [];
  if (choice.tweaks === undefined) return { design, issues: presetIssues };
  const tweaked = applyCaptionTweaks(design, choice.tweaks, { designSize: ctx.designSize });
  return { design: tweaked.design, issues: [...presetIssues, ...tweaked.issues] };
}

/** resolveCaptionDesign for a style's files, on its template's design canvas. */
export function resolveStyleCaptionDesign(
  style: StyleFiles,
  fallback: CaptionDesign,
  choice: CaptionChoice,
): ResolvedCaptionDesign {
  const designSize = designSizeOf(style.template, canvasSize('9:16'));
  return resolveCaptionDesign(style.captions, choice, { fallback, designSize, styleId: style.id });
}
