import type { EditPlan, TranscriptWord } from '@reelsmith/schema';
import { REPEAT_GAP_MS } from './visual-pacing-issues.js';

/** A word range a picture covers. */
export interface WordSpan {
  readonly startWord: number;
  readonly endWord: number;
}

/** What a picture must stay clear of, on the plan's output-time words. */
export interface BrollRoom {
  readonly words: readonly TranscriptWord[];
  /** Featured cues: a split over one hides it (CUE_IN_SPLIT). */
  readonly cues: readonly WordSpan[];
  /** Other pictures and visuals: never overlapped, and REPEAT_GAP_MS apart. */
  readonly taken: readonly WordSpan[];
}

/** A cue's entrance (about 370 ms) and exit, plus the split's lead-in. */
const CUE_CLEAR_MS = 600;
/** No picture covers the hook's first 2 s (plus the visual's 200 ms lead-in). */
const HOOK_CLEAR_MS = 2_200;
/** How far a picture may slide to find room: about a sentence either way. */
const MAX_SHIFT_WORDS = 8;

function msOf(room: BrollRoom, span: WordSpan) {
  const first = room.words[span.startWord];
  const last = room.words[span.endWord];
  return first === undefined || last === undefined
    ? undefined
    : { startMs: first.range.startMs, endMs: last.range.endMs };
}

/** True when `span` keeps `gap.padMs` from every one of `gap.others`. */
function clearOf(
  room: BrollRoom,
  span: WordSpan,
  gap: { readonly others: readonly WordSpan[]; readonly padMs: number },
) {
  const at = msOf(room, span);
  if (at === undefined) return false;
  return gap.others.every((other) => {
    const them = msOf(room, other);
    return (
      them === undefined ||
      at.endMs + gap.padMs <= them.startMs ||
      them.endMs + gap.padMs <= at.startMs
    );
  });
}

function fits(room: BrollRoom, span: WordSpan): boolean {
  const at = msOf(room, span);
  if (at === undefined || at.startMs < HOOK_CLEAR_MS) return false;
  return (
    clearOf(room, span, { others: room.cues, padMs: CUE_CLEAR_MS }) &&
    clearOf(room, span, { others: room.taken, padMs: REPEAT_GAP_MS })
  );
}

/**
 * The picture's words, slid the fewest words (earlier first) to a spot clear of featured cues
 * and other pictures; the words as asked when they already fit or nothing nearby does.
 */
export function fitBrollSpan(room: BrollRoom, span: WordSpan): WordSpan {
  if (fits(room, span)) return span;
  for (let shift = 1; shift <= MAX_SHIFT_WORDS; shift += 1) {
    for (const by of [-shift, shift]) {
      const moved = { startWord: span.startWord + by, endWord: span.endWord + by };
      if (moved.startWord >= 0 && fits(room, moved)) return moved;
    }
  }
  return span;
}

/** Each pick fitted in turn, so later picks keep clear of the ones placed before them. */
export function fitBrollSpans<T extends WordSpan>(room: BrollRoom, picks: readonly T[]): T[] {
  const taken = [...room.taken];
  return picks.map((pick) => {
    const others = taken.filter(
      (t) => t.startWord !== pick.startWord || t.endWord !== pick.endWord,
    );
    const fitted = fitBrollSpan({ ...room, taken: others }, pick);
    taken.push(fitted);
    return { ...pick, startWord: fitted.startWord, endWord: fitted.endWord };
  });
}

/** The plan's featured cues as word spans. */
export function featuredSpans(plan: EditPlan): WordSpan[] {
  const cues = plan.style.slots['featured'];
  if (!Array.isArray(cues)) return [];
  return cues.flatMap((cue: { anchor?: { startWord?: unknown; endWord?: unknown } }) => {
    const startWord = Number(cue.anchor?.startWord);
    const endWord = Number(cue.anchor?.endWord ?? startWord);
    return Number.isInteger(startWord) && Number.isInteger(endWord) ? [{ startWord, endWord }] : [];
  });
}
