import {
  BROLL_MAX_UPSCALE,
  type EditPlan,
  type TranscriptWord,
  type Visual,
} from '@reelsmith/schema';
import type { BrollMomentOptions } from './broll-moments.js';

/** The plan's say in where pictures go: word times after its cuts, and words already taken. */
export interface BrollContext {
  /** The words with ranges moved to output time (what the viewer sees when). */
  readonly words: readonly TranscriptWord[];
  readonly avoid: NonNullable<BrollMomentOptions['avoid']>;
  readonly replace: NonNullable<BrollMomentOptions['replace']>;
}

function cutBefore(cuts: EditPlan['cuts'], atMs: number): number {
  return cuts
    .filter((cut) => cut.range.startMs < atMs)
    .reduce((sum, cut) => sum + Math.min(cut.range.endMs, atMs) - cut.range.startMs, 0);
}

function isCut(cuts: EditPlan['cuts'], word: TranscriptWord): boolean {
  return cuts.some(
    (cut) => word.range.startMs >= cut.range.startMs && word.range.endMs <= cut.range.endMs,
  );
}

/** Without a plan, the transcript as spoken; with one, after its cuts, clear of its visuals. */
export function brollContext(words: readonly TranscriptWord[], plan?: EditPlan): BrollContext {
  if (plan === undefined) return { words, avoid: [], replace: [] };
  const cuts = plan.cuts;
  const shifted = words.map((word) => {
    const shift = cutBefore(cuts, word.range.startMs);
    return {
      ...word,
      range: { startMs: word.range.startMs - shift, endMs: word.range.endMs - shift },
    };
  });
  const cutWords = words
    .filter((word) => isCut(cuts, word))
    .map((w) => ({ startWord: w.i, endWord: w.i }));
  const visuals = (plan.visuals ?? []).map((v) => ({
    startWord: v.anchor.startWord,
    endWord: v.anchor.endWord,
  }));
  const replace = plan.captions.replace.map((rule) => ({ from: rule.from, to: rule.to }));
  return { words: shifted, avoid: [...visuals, ...cutWords], replace };
}

/** The words the viewer hears, at output times: cut words dropped, later words moved up. */
export function liveWords(words: readonly TranscriptWord[], plan?: EditPlan): TranscriptWord[] {
  const shifted = brollContext(words, plan).words;
  if (plan === undefined) return [...shifted];
  return shifted.filter((_, k) => {
    const word = words[k];
    return word !== undefined && !isCut(plan.cuts, word);
  });
}

/** How long the reel runs after the plan's cuts. */
export function outputMs(durationMs: number, plan?: EditPlan): number {
  return plan === undefined ? durationMs : durationMs - cutBefore(plan.cuts, durationMs);
}

export interface BrollPick {
  readonly id: string;
  readonly startWord: number;
  readonly endWord: number;
  readonly layout?: 'full-screen' | 'split' | undefined;
  readonly move?: 'push-in' | 'pull-out' | 'pan-left' | 'pan-right' | undefined;
  /** `wide`: full-screen as a 4:3 crop at full width on white, still (documentary). */
  readonly frame?: 'fill' | 'wide' | undefined;
  /** Keep these words even over a featured cue (the documentary hook starts on word one). */
  readonly pin?: boolean | undefined;
}

/** A picture is never enlarged past this: it turns soft (the schema's run rule too). */
export const MAX_UPSCALE = BROLL_MAX_UPSCALE;

/**
 * How much a wide frame enlarges the picture: the 4:3 crop of it drawn `frameWidth` wide.
 * Undefined when its size is unknown.
 */
export function wideUpscale(
  file: { readonly width?: number; readonly height?: number },
  frameWidth: number,
): number | undefined {
  if (file.width === undefined || file.height === undefined) return undefined;
  const cropWidth = Math.min(file.width, (file.height * 4) / 3);
  return cropWidth > 0 ? frameWidth / cropWidth : undefined;
}

const MOVES = ['push-in', 'pan-right', 'pull-out', 'pan-left'] as const;

/**
 * A `photo` visual for a picked picture. Tall pictures fill the frame; wide ones (or unknown
 * shapes) take the split's top half, so they are not blown up and the speaker stays in view.
 * Moves take turns so a run of pictures does not repeat itself.
 */
export function photoVisual(
  pick: BrollPick,
  file: { readonly path: string; readonly width?: number; readonly height?: number },
  index: number,
): Visual {
  const tall = file.width !== undefined && file.height !== undefined && file.height > file.width;
  const base = {
    id: `broll-${String(pick.startWord)}`,
    template: 'photo',
    anchor: { startWord: pick.startWord, endWord: pick.endWord },
    theme: 'style-default',
  };
  if (pick.frame === 'wide')
    return { ...base, layout: 'full-screen', data: { image: file.path, frame: 'wide' } };
  return {
    ...base,
    layout: pick.layout ?? (tall ? 'full-screen' : 'split'),
    data: { image: file.path, move: pick.move ?? MOVES[index % MOVES.length] },
  };
}

/**
 * A `video` visual for a picked clip from the user's folder, played muted from `startMs` (its
 * liveliest stretch). Tall clips fill the frame; wide ones take the split's top half.
 */
export function videoVisual(
  pick: BrollPick,
  clip: { readonly path: string; readonly width?: number; readonly height?: number },
  startMs: number,
): Visual {
  const tall = clip.width !== undefined && clip.height !== undefined && clip.height > clip.width;
  return {
    id: `broll-${String(pick.startWord)}`,
    template: 'video',
    anchor: { startWord: pick.startWord, endWord: pick.endWord },
    layout: pick.layout ?? (tall ? 'full-screen' : 'split'),
    data: { video: clip.path, startMs: Math.max(0, Math.round(startMs)) },
    theme: 'style-default',
  };
}

/** Some picture titles run to a paragraph; a line in the reply needs only the start. */
export function shortTitle(title: string): string {
  return title.length <= 70 ? title : `${title.slice(0, 67).trimEnd()}…`;
}
