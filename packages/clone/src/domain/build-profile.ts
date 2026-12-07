/** Turns per-reel measurements into one StyleProfile, with warnings for guessed fields. Pure. */
import { STYLE_PROFILE_VERSION, type PlanIssue, type StyleProfile } from '@reelsmith/schema';
import { placeCaptions, type ReelCaptions } from './caption-position.js';
import { summarisePace } from './cut-pace.js';
import { combineMusic } from './music.js';
import type { TempoEstimate } from './tempo.js';
import type { CaptionCase } from './text-case.js';

/** What was measured in one reel. */
export interface ReelMeasurement {
  readonly path: string;
  readonly durationMs: number;
  readonly cutsMs: readonly number[];
  readonly captions: ReelCaptions;
  readonly music: TempoEstimate;
}

/** Caption text facts from an OCR reader, when one is installed. */
export interface CaptionText {
  readonly case?: CaptionCase;
  readonly wordsPerLine?: number;
}

export interface ProfileInput {
  readonly id: string;
  readonly name: string;
  readonly reels: readonly ReelMeasurement[];
  readonly text?: CaptionText;
}

export interface BuiltProfile {
  readonly profile: StyleProfile;
  readonly warnings: readonly PlanIssue[];
}

/** Lower middle of a 9:16 frame, clear of the platform buttons: used when no captions are seen. */
export const DEFAULT_CAPTION_Y = 0.7;

function warning(code: string, path: string, message: string): PlanIssue {
  return { severity: 'warning', code, path, message };
}

function buildCaptions(input: ProfileInput): {
  captions: StyleProfile['captions'];
  warnings: PlanIssue[];
} {
  const warnings: PlanIssue[] = [];
  const placement = placeCaptions(input.reels.map((reel) => reel.captions));
  if (placement === undefined) {
    const y = String(DEFAULT_CAPTION_Y);
    const text = `No burned-in captions were seen; yFraction is the default ${y}.`;
    warnings.push(warning('CAPTIONS_NOT_FOUND', 'captions.yFraction', text));
  }
  const textCase = input.text?.case;
  if (textCase === undefined) {
    const text = 'Caption case could not be read (no OCR), so it is "mixed".';
    warnings.push(warning('CAPTION_CASE_UNKNOWN', 'captions.case', text));
  }
  const perLine = input.text?.wordsPerLine;
  return {
    captions: {
      yFraction: placement?.yFraction ?? DEFAULT_CAPTION_Y,
      case: textCase ?? 'mixed',
      ...(perLine === undefined ? {} : { wordsPerLine: perLine }),
    },
    warnings,
  };
}

export function buildProfile(input: ProfileInput): BuiltProfile {
  const pace = summarisePace(input.reels);
  const { captions, warnings } = buildCaptions(input);
  const profile: StyleProfile = {
    version: STYLE_PROFILE_VERSION,
    id: input.id,
    name: input.name,
    reels: input.reels.length,
    cuts: pace,
    captions,
    music: combineMusic(input.reels.map((reel) => reel.music)),
  };
  return { profile, warnings };
}
