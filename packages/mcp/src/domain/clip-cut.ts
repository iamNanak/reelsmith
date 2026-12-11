import type { TimeRange, TranscriptWord } from '@reelsmith/schema';
import type { ClipRecord } from './clip-record.js';
import { spanTimes } from './clip-sentences.js';
import { joinPath } from './resolve-user-path.js';
import { bareWord } from './word-kinds.js';

/** Extra source kept on each side of a cut, so whisper hears the edge words whole. */
export const CUT_MARGIN_MS = 1_000;

/** The span of the long source to cut out for a clip: the clip plus a margin. */
export function cutSpanOf(clip: TimeRange, durationMs: number): TimeRange {
  return {
    startMs: Math.max(0, clip.startMs - CUT_MARGIN_MS),
    endMs: Math.min(durationMs, clip.endMs + CUT_MARGIN_MS),
  };
}

/** `<workDir>/<analysisId>/cuts/<clipId>/<source name>.mp4`: reels then read "talk c12-87.mp4". */
export function cutFilePath(at: {
  workDir: string;
  analysisId: string;
  clipId: string;
  sourcePath: string;
}): string {
  const base = at.sourcePath.split(/[\\/]/u).at(-1) ?? 'clip';
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  return joinPath(at.workDir, at.analysisId, 'cuts', at.clipId, `${stem}.mp4`);
}

/** How far from the shifted edge the cut's re-heard words are searched for the clip's words. */
const SEARCH_MS = 2_500;
/** Words matched at each edge: the clip's first (or last) words, then fewer. */
const EDGE_WORDS = [3, 2, 1] as const;

const bare = (text: string): string => bareWord(text).replace(/[^\p{L}\p{N}]/gu, '');

interface Edge {
  readonly needle: readonly string[];
  readonly nearMs: number;
  readonly side: 'start' | 'end';
}

/** The cut word where the clip's own first (or last) words are, nearest the shifted edge. */
function alignEdge(words: readonly TranscriptWord[], edge: Edge): number | undefined {
  for (const count of EDGE_WORDS) {
    const needle = edge.side === 'start' ? edge.needle.slice(0, count) : edge.needle.slice(-count);
    const found = needle.length < count ? undefined : nearestRun(words, needle, edge);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Where the run of words `needle` starts (or ends) in the cut, nearest the edge. */
function nearestRun(
  words: readonly TranscriptWord[],
  needle: readonly string[],
  edge: Edge,
): number | undefined {
  let best: { at: number; distance: number } | undefined;
  for (let i = 0; i + needle.length <= words.length; i++) {
    const at = edge.side === 'start' ? i : i + needle.length - 1;
    const distance = Math.abs((words[at]?.range.startMs ?? Infinity) - edge.nearMs);
    if (distance > SEARCH_MS || (best !== undefined && distance >= best.distance)) continue;
    if (needle.every((n, k) => bare(words[i + k]?.text ?? '') === n)) best = { at, distance };
  }
  return best?.at;
}

const mid = (word: TranscriptWord): number => (word.range.startMs + word.range.endMs) / 2;

/** Fallback: the words whose middle falls inside the shifted span. */
function byTime(words: readonly TranscriptWord[], span: TimeRange): [number, number] | undefined {
  const inside = words.filter((w) => mid(w) >= span.startMs && mid(w) <= span.endMs);
  const first = inside[0];
  const last = inside.at(-1);
  return first === undefined || last === undefined ? undefined : [first.i, last.i];
}

export interface CutFacts {
  readonly offsetMs: number;
  readonly words: readonly TranscriptWord[];
  readonly speech: readonly TimeRange[];
  readonly durationMs: number;
}

/**
 * The clip in the cut file's own analysis. Whisper hears the cut afresh, so its words differ a
 * little in time and splitting: the clip's first and last words are found again near the shifted
 * edges by their text, and the span is padded the way find_clips pads (spanTimes).
 */
export function clipInCut(clip: ClipRecord, cut: CutFacts): ClipRecord {
  const shifted = {
    startMs: Math.max(0, clip.startMs - cut.offsetMs),
    endMs: Math.min(cut.durationMs, clip.endMs - cut.offsetMs),
  };
  const needle = clip.text
    .split(/\s+/u)
    .map(bare)
    .filter((w) => w !== '');
  const start = alignEdge(cut.words, { needle, nearMs: shifted.startMs, side: 'start' });
  const end = alignEdge(cut.words, { needle, nearMs: shifted.endMs, side: 'end' });
  const fallback = byTime(cut.words, shifted);
  const startWord = start ?? fallback?.[0];
  const endWord = end ?? fallback?.[1];
  if (startWord === undefined || endWord === undefined || endWord < startWord) {
    return { ...clip, ...shifted, startWord: 0, endWord: -1, shots: [] };
  }
  const times = spanTimes(cut, { startWord, endWord });
  return { ...clip, startWord, endWord, ...times, shots: [] };
}
