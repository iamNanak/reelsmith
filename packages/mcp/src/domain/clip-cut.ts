import type { TimeRange, TranscriptWord } from '@reelsmith/schema';
import type { ClipRecord } from './clip-record.js';

/** Extra source kept on each side of a cut, so whisper hears the edge words whole. */
export const CUT_MARGIN_MS = 1_000;
/** Room kept around the clip's first and last words when its edges are re-fitted. */
const EDGE_ROOM_MS = 120;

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
  return `${at.workDir}/${at.analysisId}/cuts/${at.clipId}/${stem}.mp4`;
}

const mid = (word: TranscriptWord): number => (word.range.startMs + word.range.endMs) / 2;

/** The clip in the cut file's own analysis: shifted by the cut's start and fitted to its words. */
export function clipInCut(
  clip: ClipRecord,
  cut: { offsetMs: number; words: readonly TranscriptWord[]; durationMs: number },
): ClipRecord {
  const startMs = Math.max(0, clip.startMs - cut.offsetMs);
  const endMs = Math.min(cut.durationMs, clip.endMs - cut.offsetMs);
  const inside = cut.words.filter((w) => mid(w) >= startMs && mid(w) <= endMs);
  const first = inside[0];
  const last = inside.at(-1);
  if (first === undefined || last === undefined) {
    return { ...clip, startMs, endMs, startWord: 0, endWord: -1, shots: [] };
  }
  const before = cut.words[first.i - 1]?.range.endMs ?? 0;
  const after = cut.words[last.i + 1]?.range.startMs ?? cut.durationMs;
  return {
    ...clip,
    startWord: first.i,
    endWord: last.i,
    startMs: Math.max(before, Math.min(startMs, first.range.startMs - EDGE_ROOM_MS), 0),
    endMs: Math.min(after, Math.max(endMs, last.range.endMs + EDGE_ROOM_MS), cut.durationMs),
    shots: [],
  };
}
