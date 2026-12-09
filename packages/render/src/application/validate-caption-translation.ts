import { canvasSize, type Captions, type PlanIssue } from '@reelsmith/schema';
import type { CaptionDesign } from '../domain/caption-paint.js';
import { drawsTranslation } from '../domain/caption-segments.js';
import { translationLengthHints, translationSummary } from '../domain/caption-translation-hint.js';
import { designSizeOf } from '../domain/frame-layout.js';
import type { StyleFiles } from '../ports/style-source.port.js';

/**
 * The translation checks that need the style (ruling R7); the ones that need only the plan and
 * the analysis live in @reelsmith/schema. "Drawn" means captions on, a translation, and `show`
 * not false (`drawsTranslation`).
 */

const FILE_ONLY = 'set captions.translation.show to false to keep it for the subtitle file only';

/** Captions are off but a translation would be drawn: nothing shows on the video. */
export function hiddenTranslation(captions: Captions): PlanIssue[] {
  if (captions.enabled || !drawsTranslation({ ...captions, enabled: true })) return [];
  return [
    {
      severity: 'warning',
      code: 'CAPTION_TRANSLATION_HIDDEN',
      path: 'captions.translation',
      message: 'Captions are off, so the translation is not drawn on the video either.',
      hint: `Turn captions on to show it, or ${FILE_ONLY}.`,
    },
  ];
}

export interface DrawnTranslationInput {
  readonly captions: Captions;
  readonly style: StyleFiles;
  /** The design render uses for this plan (resolved with `bilingual: true`). */
  readonly design: CaptionDesign;
}

/** The preset the design came from: the plan's, when the style has it, else the default. */
function presetIdOf(captions: Captions, style: StyleFiles): string {
  const set = style.captions;
  if (set === undefined) return 'default';
  const asked = captions.preset;
  return asked !== undefined && set.presets.has(asked) ? asked : set.defaultId;
}

function unsupported(captions: Captions, style: StyleFiles): PlanIssue {
  const entries = style.captions === undefined ? [] : [...style.captions.presets];
  const presets = entries
    .filter(([, entry]) => entry.design.translation !== undefined)
    .map(([id]) => id);
  const hint =
    presets.length === 0
      ? `No preset of style "${style.id}" has a second line yet: pick another style, or ${FILE_ONLY}.`
      : `Pick a preset with a second line (${presets.join(', ')}), or another style, or ${FILE_ONLY}.`;
  return {
    severity: 'error',
    code: 'CAPTION_TRANSLATION_UNSUPPORTED',
    path: 'captions.translation',
    message: `Caption preset "${presetIdOf(captions, style)}" of style "${style.id}" has no second-line (translation) design, so the translation cannot be drawn.`,
    hint,
  };
}

/**
 * For a translation that is drawn: UNSUPPORTED when the preset has no second-line design (there
 * is no default design, ruling R1), else a TOO_LONG hint for each segment longer than the
 * preset's lines × characters per line.
 */
export function drawnTranslationIssues(input: DrawnTranslationInput): PlanIssue[] {
  const { captions, style, design } = input;
  const segments = captions.translation?.segments ?? [];
  const summary = translationSummary(design, designSizeOf(style.template, canvasSize('9:16')));
  if (summary === undefined) return [unsupported(captions, style)];
  return translationLengthHints(segments, summary);
}
