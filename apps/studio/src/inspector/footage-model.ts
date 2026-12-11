// What the footage panel shows: the shots found per video, and the plan's footage visuals that
// can take another shot. Pure.
import type { EditPlan, TranscriptWord } from '@reelsmith/schema';

export interface Shot {
  readonly id: string;
  readonly path: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly thumbnail?: string;
  /** Where a piece of the chosen visual's length starts (find_footage with lengthMs). */
  readonly inMs?: number;
  readonly crop?: { readonly top: number; readonly bottom: number };
  readonly onWhite?: boolean;
  /** Blown up past the sharpness limit: not offered. */
  readonly soft?: boolean;
  readonly sourceUrl?: string;
}

export interface FootageFileView {
  readonly file: string;
  readonly path: string;
  readonly durationMs: number;
  readonly shots: readonly Shot[];
  readonly dropped: {
    readonly short: number;
    readonly black: number;
    readonly static: number;
    readonly overlay?: number;
  };
}

/** A video visual playing one of the footage files. */
export interface FootageVisual {
  readonly id: string;
  readonly startWord: number;
  readonly endWord: number;
  readonly path: string;
  readonly startMs: number;
  /** How long it is on screen: its words' span. */
  readonly lengthMs: number;
  readonly text: string;
}

export function fileSummary(file: FootageFileView): string {
  const { short, black, static: still, overlay = 0 } = file.dropped;
  const left = short + black + still + overlay;
  const soft = file.shots.filter((s) => s.soft === true).length;
  const leftNote = left === 0 ? '' : ` (${String(left)} left out: short, black, still or covered)`;
  const softNote = soft === 0 ? '' : `, ${String(soft)} too soft to use`;
  return `${file.file}: ${String(file.shots.length)} shots${leftNote}${softNote}`;
}

/** The shots a visual may swap to: sharp ones only. */
export const usableShots = (file: FootageFileView): Shot[] =>
  file.shots.filter((s) => s.soft !== true);

function videoData(data: unknown): { video: string; startMs: number } | undefined {
  const { video, startMs } = (data ?? {}) as { video?: unknown; startMs?: unknown };
  if (typeof video !== 'string') return undefined;
  return { video, startMs: typeof startMs === 'number' ? startMs : 0 };
}

/** The plan's video visuals whose clip is one of the footage files, in time order. */
export function footageVisuals(
  plan: EditPlan | undefined,
  words: readonly TranscriptWord[],
  files: readonly FootageFileView[],
): FootageVisual[] {
  const paths = new Set(files.map((f) => f.path));
  return (plan?.visuals ?? [])
    .flatMap((v) => {
      const data = v.template === 'video' ? videoData(v.data) : undefined;
      if (data === undefined || !paths.has(data.video)) return [];
      const { startWord, endWord } = v.anchor;
      const first = words[startWord]?.range.startMs ?? 0;
      const last = words[endWord]?.range.endMs ?? first;
      const text = words
        .slice(startWord, endWord + 1)
        .map((w) => w.text)
        .join(' ');
      return [
        {
          id: v.id,
          startWord,
          endWord,
          path: data.video,
          startMs: data.startMs,
          lengthMs: Math.max(500, last - first),
          text,
        },
      ];
    })
    .sort((a, b) => a.startWord - b.startWord);
}

/** The shot a visual plays now, if any. */
export function shotOf(visual: FootageVisual, files: readonly FootageFileView[]): Shot | undefined {
  return files
    .flatMap((f) => f.shots)
    .find((s) => s.path === visual.path && visual.startMs >= s.startMs && visual.startMs < s.endMs);
}

/** Data that belongs to the shot, not the visual: replaced on a swap. */
const SHOT_KEYS = new Set(['crop', 'onWhite', 'sourceUrl']);

/** The update_visual command that puts `shot` in `visual`, starting at its in-point. */
export function swapCommand(
  plan: EditPlan,
  at: { visual: FootageVisual; shot: Shot },
): { op: 'update_visual'; id: string; changes: Record<string, unknown> } | undefined {
  const current = plan.visuals?.find((v) => v.id === at.visual.id);
  if (current === undefined) return undefined;
  const startMs = Math.round(at.shot.inMs ?? at.shot.startMs);
  const kept = Object.fromEntries(
    Object.entries(current.data).filter(([key]) => !SHOT_KEYS.has(key)),
  );
  const { crop, sourceUrl } = at.shot;
  const cropped = crop !== undefined && crop.top + crop.bottom > 0;
  const data = {
    ...kept,
    video: at.shot.path,
    startMs,
    ...(cropped ? { crop } : {}),
    ...(at.shot.onWhite === true && current.layout === 'full-screen' ? { onWhite: true } : {}),
    ...(sourceUrl === undefined ? {} : { sourceUrl }),
  };
  return { op: 'update_visual', id: current.id, changes: { data } };
}
