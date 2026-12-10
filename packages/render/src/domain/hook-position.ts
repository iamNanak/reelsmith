import type { PlanIssue } from '@reelsmith/schema';
import type { Rect } from './geometry.js';
import { AUTO_POSITION } from './hook-choices.js';
import type { HookPosition } from './hook-preset-parts.js';

/**
 * Where the hook card's text block goes on the design canvas (hook card plan 5.2 steps 6–7,
 * decision 0013 "Place"). Returns one vertical shift for the whole hook design canvas, the same
 * "move the whole cue" mechanism as `cueDest` in render-setup.ts.
 *
 * Everything is in **design pixels** (the style's 1080×1920 canvas, y grows downward). Every
 * output canvas draws the design scaled into its safe box (`FrameLayout.designDest`), so the
 * caller passes the design safe box (`safeBox(designSize)`), the face box and caption block top
 * converted to design pixels, and multiplies the returned shift by `designScale`. The answer is
 * then the same on 9:16, 16:9, 1:1, 4:5 and 4:3.
 *
 * Block centring (sign checked against the slot contract): the template is designed for
 * `maxLines` lines laid out top to bottom, `slot:line-1` highest, each next line `lineStepPx`
 * lower, block centre at `designedCentreY`. The engine fills lines from `line-1` and leaves the
 * rest empty, so `n` lines have their centre `(maxLines − n) × lineStepPx / 2` **above** the
 * designed centre. Shifting by
 *   shift = (centreY − designedCentreY) + (maxLines − n) × lineStepPx / 2
 * puts the n-line block's centre on `centreY`. Positive = down, negative = up.
 *
 * Position rules:
 * - A named position uses its y; it may cover the face (`HOOK_COVERS_FACE`) or the captions
 *   (`HOOK_CAPTION_COLLISION`), both warnings: the agent asked for it.
 * - `auto` tries positions in designer order and takes the first whose block is clear of the
 *   face box (vertical overlap only: the block spans most of the width) and, when captions
 *   show, ends at or above the caption block top. Captions outrank the face: if none clears
 *   both, the first that clears the captions is used (`HOOK_COVERS_FACE`); if none clears the
 *   captions, the highest position (smallest y) is used (`HOOK_CAPTION_COLLISION`). Without a
 *   face box the face counts as clear and `CUE_PLACEMENT_NO_FACE` warns.
 * - Every candidate is first clamped so the block stays inside the safe box; the checks use
 *   the clamped place. There is no extra top margin beyond the safe box in v1: designer
 *   positions decide (the top margin is still open in decision 0013).
 */
export interface HookPlaceInput {
  /** The preset's named block-centre y values, in designer order; never empty. */
  readonly positions: readonly HookPosition[];
  /** A position name, or "auto". */
  readonly requested: string;
  /** Lines actually used, 1..maxLines. */
  readonly lines: number;
  readonly maxLines: number;
  readonly lineStepPx: number;
  /** Centre y of the designed `maxLines`-line block in the template, same convention as positions. */
  readonly designedCentreY: number;
  /** The design canvas's safe box. */
  readonly safeBox: Rect;
  /** Half the block's height; default `lines × lineStepPx / 2` (one line step per line). */
  readonly halfHeightPx?: number;
  /** Median face box while the hook shows; absent without a face track. */
  readonly faceBox?: Rect;
  /** Top of the caption block; only when captions show during the hook. */
  readonly captionTopY?: number;
  /** Plan path for issues; default `style.slots.hook.position`. */
  readonly path?: string;
}

export interface HookPlacement {
  /** Vertical shift for the whole hook design canvas, design px; positive = down. */
  readonly shiftPx: number;
  /** The position used. */
  readonly position: string;
  /** Where the block's centre lands after clamping, design px. */
  readonly centreY: number;
  readonly issues: readonly PlanIssue[];
}

interface Candidate {
  readonly name: string;
  readonly centreY: number;
  readonly clearsFace: boolean;
  readonly clearsCaptions: boolean;
}

interface Choice {
  readonly candidate: Candidate;
  readonly codes: readonly IssueCode[];
}

type IssueCode = 'HOOK_COVERS_FACE' | 'HOOK_CAPTION_COLLISION' | 'CUE_PLACEMENT_NO_FACE';

const DEFAULT_PATH = 'style.slots.hook.position';

function halfHeight(input: HookPlaceInput): number {
  return input.halfHeightPx ?? (input.lines * input.lineStepPx) / 2;
}

/** The centre kept so the block stays inside the safe box; a too-tall block keeps its top in. */
function clampCentre(y: number, half: number, box: Rect): number {
  const low = box.y + half;
  const high = box.y + box.height - half;
  return Math.max(low, Math.min(high, y));
}

function candidateAt(input: HookPlaceInput, position: HookPosition): Candidate {
  const half = halfHeight(input);
  const centreY = clampCentre(position.y, half, input.safeBox);
  const top = centreY - half;
  const bottom = centreY + half;
  const face = input.faceBox;
  const clearsFace = face === undefined || bottom <= face.y || top >= face.y + face.height;
  const clearsCaptions = input.captionTopY === undefined || bottom <= input.captionTopY;
  return { name: position.name, centreY, clearsFace, clearsCaptions };
}

function namedWarnings(candidate: Candidate): IssueCode[] {
  const codes: IssueCode[] = [];
  if (!candidate.clearsFace) codes.push('HOOK_COVERS_FACE');
  if (!candidate.clearsCaptions) codes.push('HOOK_CAPTION_COLLISION');
  return codes;
}

function highest(candidates: readonly Candidate[]): Candidate {
  return candidates.reduce((best, item) => (item.centreY < best.centreY ? item : best));
}

function autoChoice(candidates: readonly Candidate[]): Choice {
  const clear = candidates.find((item) => item.clearsFace && item.clearsCaptions);
  if (clear !== undefined) return { candidate: clear, codes: [] };
  const belowFace = candidates.find((item) => item.clearsCaptions);
  if (belowFace !== undefined) return { candidate: belowFace, codes: ['HOOK_COVERS_FACE'] };
  return { candidate: highest(candidates), codes: ['HOOK_CAPTION_COLLISION'] };
}

const MESSAGES: Readonly<Record<IssueCode, { message: string; hint: string }>> = {
  HOOK_COVERS_FACE: {
    message: "covers the speaker's face while the hook shows.",
    hint: 'Use position "auto", or a position away from the face.',
  },
  HOOK_CAPTION_COLLISION: {
    message: 'overlaps the captions while the hook shows.',
    hint: 'Hide captions during the hook (captions: "hide"), or pick a higher position.',
  },
  CUE_PLACEMENT_NO_FACE: {
    message: 'was placed without a face track, so it may cover the speaker.',
    hint: 'Analyze the clip again with face tracking.',
  },
};

function issueFor(code: IssueCode, position: string, path: string): PlanIssue {
  const { message, hint } = MESSAGES[code];
  return { severity: 'warning', code, path, message: `The hook at "${position}" ${message}`, hint };
}

function choose(input: HookPlaceInput, candidates: readonly Candidate[]): Choice {
  if (input.requested !== AUTO_POSITION) {
    const named = candidates.find((item) => item.name === input.requested);
    if (named !== undefined) return { candidate: named, codes: namedWarnings(named) };
  }
  const choice = autoChoice(candidates);
  if (input.faceBox !== undefined) return choice;
  return { ...choice, codes: ['CUE_PLACEMENT_NO_FACE', ...choice.codes] };
}

/**
 * Places the hook block. An unknown position name is caught earlier by validation
 * (`HOOK_POSITION_UNKNOWN`); here it is placed as "auto". `positions` must not be empty
 * (hooks.json guarantees it).
 */
export function placeHook(input: HookPlaceInput): HookPlacement {
  const candidates = input.positions.map((position) => candidateAt(input, position));
  const { candidate, codes } = choose(input, candidates);
  const unusedLines = input.maxLines - input.lines;
  const shiftPx = candidate.centreY - input.designedCentreY + (unusedLines * input.lineStepPx) / 2;
  const path = input.path ?? DEFAULT_PATH;
  return {
    shiftPx,
    position: candidate.name,
    centreY: candidate.centreY,
    issues: codes.map((code) => issueFor(code, candidate.name, path)),
  };
}
