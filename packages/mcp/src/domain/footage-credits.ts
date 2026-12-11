/**
 * The credits written beside a reel that uses the user's footage: per video visual, where it
 * sits in the reel, the source file, the moment used and the original link when its notes give
 * one. Pure.
 */
import type { EditPlan, TranscriptWord } from '@reelsmith/schema';

interface VideoData {
  readonly video: string;
  readonly startMs: number;
  readonly sourceUrl?: string;
}

function videoData(data: unknown): VideoData | undefined {
  const { video, startMs, sourceUrl } = (data ?? {}) as Record<string, unknown>;
  if (typeof video !== 'string') return undefined;
  return {
    video,
    startMs: typeof startMs === 'number' ? startMs : 0,
    ...(typeof sourceUrl === 'string' ? { sourceUrl } : {}),
  };
}

const s = (ms: number): string => (ms / 1000).toFixed(2);

/** `<reel>.mp4` → `<reel> credits.txt`. */
export function creditsPathFor(reelPath: string): string {
  return `${reelPath.replace(/\.[^./\\]+$/u, '')} credits.txt`;
}

/** The credits text, or undefined when the plan shows no video footage. */
export function footageCredits(
  plan: EditPlan,
  words: readonly TranscriptWord[],
): string | undefined {
  const rows = (plan.visuals ?? [])
    .flatMap((v) => {
      const data = v.template === 'video' ? videoData(v.data) : undefined;
      if (data === undefined) return [];
      const from = words[v.anchor.startWord]?.range.startMs ?? 0;
      const to = words[v.anchor.endWord]?.range.endMs ?? from;
      return [{ from, length: to - from, data }];
    })
    .sort((a, b) => a.from - b.from);
  if (rows.length === 0) return undefined;
  const lines = rows.map(
    (r) =>
      `${s(r.from)} s (source clock): ${r.data.video} at ${s(r.data.startMs)}–${s(r.data.startMs + r.length)} s; ${r.data.sourceUrl ?? 'original URL unknown'}`,
  );
  return [
    'Footage used in this reel (source file → moment used → original URL)',
    ...lines,
    '',
  ].join('\n');
}
