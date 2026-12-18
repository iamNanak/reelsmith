import type { PlanIssue } from '@reelsmith/schema';
import type { CoverBand } from './cover-band.js';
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
 * - With a `coverBand` (the 1:1 cover crop, see cover-band.ts) `auto` also keeps the card in
 *   the crop, trying in order, each tier over the positions in designer order: (1) a designer y
 *   inside the band and clear of face and captions; (2) the same position nudged (centre moved
 *   just enough for the block to sit inside the band) and clear; (3) a designer y outside the
 *   band that is clear (`COVER_OUTSIDE_CROP`: a readable card off the face beats one in the
 *   crop); (4) the face/caption fallback above, run on the nudged places so the card at least
 *   stays in the crop. Named positions are never nudged: the agent asked for that y.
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
  /**
   * Height of the header (picture, number) stacked above the text block, design px; absent = 0.
   * The face, caption, cover-band and safe-box checks all see the block plus this header.
   */
  readonly extraTopPx?: number;
  /** Median face box while the hook shows; absent without a face track. */
  readonly faceBox?: Rect;
  /** Top of the caption block; only when captions show during the hook. */
  readonly captionTopY?: number;
  /** The cover crop band, design px; absent = no cover check (today's placement exactly). */
  readonly coverBand?: CoverBand;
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
  /** The top of the text block (below any header), design px. */
  readonly textTopY: number;
  readonly issues: readonly PlanIssue[];
}

interface Candidate {
  readonly name: string;
  readonly centreY: number;
  readonly clearsFace: boolean;
  readonly clearsCaptions: boolean;
  readonly inBand: boolean;
}

interface Choice {
  readonly candidate: Candidate;
  readonly codes: readonly IssueCode[];
  /** Chosen by the `auto` search, which changes the hints (auto already tried every place). */
  readonly auto: boolean;
}

type IssueCode =
  'HOOK_COVERS_FACE' | 'HOOK_CAPTION_COLLISION' | 'CUE_PLACEMENT_NO_FACE' | 'COVER_OUTSIDE_CROP';

const DEFAULT_PATH = 'style.slots.hook.position';

function halfHeight(input: HookPlaceInput): number {
  return input.halfHeightPx ?? (input.lines * input.lineStepPx) / 2;
}

function extraTop(input: HookPlaceInput): number {
  return input.extraTopPx ?? 0;
}

/**
 * The centre kept so the block and its header stay inside the box. When both are too tall the
 * text wins (its bottom sits on the box bottom and the header is shrunk later, hook-header.ts);
 * a text block too tall on its own keeps its top in, as before headers existed.
 */
function clampCentre(input: HookPlaceInput, y: number, box: Rect): number {
  const half = halfHeight(input);
  const low = box.y + half + extraTop(input);
  const high = box.y + box.height - half;
  return Math.max(box.y + half, Math.min(high, Math.max(low, y)));
}

/**
 * The block's top and bottom for a centre, the header above the text included. The one place
 * block extent is computed, so the face, caption and cover checks all see the header.
 */
function blockSpan(input: HookPlaceInput, centreY: number): { top: number; bottom: number } {
  const half = halfHeight(input);
  return { top: centreY - half - extraTop(input), bottom: centreY + half };
}

/** A candidate at a centre already kept inside the safe box. */
function candidateAt(input: HookPlaceInput, name: string, centreY: number): Candidate {
  const { top, bottom } = blockSpan(input, centreY);
  const face = input.faceBox;
  const band = input.coverBand;
  const clearsFace = face === undefined || bottom <= face.y || top >= face.y + face.height;
  const clearsCaptions = input.captionTopY === undefined || bottom <= input.captionTopY;
  const inBand = band === undefined || (top >= band.top && bottom <= band.bottom);
  return { name, centreY, clearsFace, clearsCaptions, inBand };
}

function designerCandidate(input: HookPlaceInput, position: HookPosition): Candidate {
  const centreY = clampCentre(input, position.y, input.safeBox);
  return candidateAt(input, position.name, centreY);
}

/** The designer place moved just enough for the block to sit inside the band (and safe box). */
function nudged(input: HookPlaceInput, band: CoverBand, from: Candidate): Candidate {
  const box = input.safeBox;
  const top = Math.max(band.top, box.y);
  const bottom = Math.min(band.bottom, box.y + box.height);
  const inside: Rect = { x: box.x, y: top, width: box.width, height: bottom - top };
  return candidateAt(input, from.name, clampCentre(input, from.centreY, inside));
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

const clear = (item: Candidate): boolean => item.clearsFace && item.clearsCaptions;

/** Today's search: clear of both, else clear of the captions, else the highest. */
function fallbackChoice(candidates: readonly Candidate[]): Choice {
  const both = candidates.find(clear);
  if (both !== undefined) return { candidate: both, codes: [], auto: true };
  const belowFace = candidates.find((item) => item.clearsCaptions);
  if (belowFace !== undefined) {
    return { candidate: belowFace, codes: ['HOOK_COVERS_FACE'], auto: true };
  }
  return { candidate: highest(candidates), codes: ['HOOK_CAPTION_COLLISION'], auto: true };
}

/** Tiers 1–4 of the cover-band search (see the header). */
function bandChoice(
  input: HookPlaceInput,
  band: CoverBand,
  designer: readonly Candidate[],
): Choice {
  const inBand = designer.find((item) => item.inBand && clear(item));
  if (inBand !== undefined) return { candidate: inBand, codes: [], auto: true };
  const moved = designer.map((item) => nudged(input, band, item));
  const fits = moved.find(clear);
  if (fits !== undefined) return { candidate: fits, codes: [], auto: true };
  const outside = designer.find(clear);
  if (outside !== undefined) {
    return { candidate: outside, codes: ['COVER_OUTSIDE_CROP'], auto: true };
  }
  return fallbackChoice(moved);
}

function autoChoice(input: HookPlaceInput, designer: readonly Candidate[]): Choice {
  const band = input.coverBand;
  return band === undefined ? fallbackChoice(designer) : bandChoice(input, band, designer);
}

const MESSAGES: Readonly<Record<IssueCode, { message: string; hint: string }>> = {
  HOOK_COVERS_FACE: {
    message: "covers the speaker's face while the hook shows.",
    hint: 'Use position "auto": it keeps the card off the face and inside the cover crop when it can.',
  },
  HOOK_CAPTION_COLLISION: {
    message: 'overlaps the captions while the hook shows.',
    hint: 'Hide captions during the hook (captions: "hide"), or pick a higher position.',
  },
  CUE_PLACEMENT_NO_FACE: {
    message: 'was placed without a face track, so it may cover the speaker.',
    hint: 'Analyze the clip again with face tracking.',
  },
  COVER_OUTSIDE_CROP: {
    message:
      'sits outside the 1:1 crop feed grids use for the cover: no place inside it is clear of the face and captions.',
    hint: 'Shorten the hook to fewer lines so it fits inside the crop clear of the face.',
  },
};

/** An `auto` hook already tried every place, so "use auto" would loop; the text must shrink. */
const AUTO_FACE_HINT =
  'Shorten the hook to fewer lines; there is no place clear of the face for this many.';

function issueFor(code: IssueCode, choice: Choice, path: string): PlanIssue {
  const { message, hint } = MESSAGES[code];
  return {
    severity: 'warning',
    code,
    path,
    message: `The hook at "${choice.candidate.name}" ${message}`,
    hint: choice.auto && code === 'HOOK_COVERS_FACE' ? AUTO_FACE_HINT : hint,
  };
}

function choose(input: HookPlaceInput, candidates: readonly Candidate[]): Choice {
  if (input.requested !== AUTO_POSITION) {
    const named = candidates.find((item) => item.name === input.requested);
    if (named !== undefined) return { candidate: named, codes: namedWarnings(named), auto: false };
  }
  const choice = autoChoice(input, candidates);
  if (input.faceBox !== undefined) return choice;
  return { ...choice, codes: ['CUE_PLACEMENT_NO_FACE', ...choice.codes] };
}

/**
 * Places the hook block. An unknown position name is caught earlier by validation
 * (`HOOK_POSITION_UNKNOWN`); here it is placed as "auto". `positions` must not be empty
 * (hooks.json guarantees it).
 */
export function placeHook(input: HookPlaceInput): HookPlacement {
  const candidates = input.positions.map((position) => designerCandidate(input, position));
  const choice = choose(input, candidates);
  const { candidate, codes } = choice;
  const unusedLines = input.maxLines - input.lines;
  const shiftPx = candidate.centreY - input.designedCentreY + (unusedLines * input.lineStepPx) / 2;
  const path = input.path ?? DEFAULT_PATH;
  return {
    shiftPx,
    position: candidate.name,
    centreY: candidate.centreY,
    textTopY: candidate.centreY - halfHeight(input),
    issues: codes.map((code) => issueFor(code, choice, path)),
  };
}
