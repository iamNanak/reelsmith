import type { EditPlan, TranscriptWord, Visual } from '@reelsmith/schema';
import type { BeatIdea, DirectorBeat } from '../domain/director-types.js';
import {
  beatPieces,
  createShotPicker,
  inPointMs,
  pieceMaxMs,
  type BeatPiece,
  type ShotPicker,
  type TimedWord,
} from '../domain/footage-pick.js';
import type { BrollLibrary, FootageReport, FootageShot } from '../ports/broll-library.port.js';
import type { WorkStore } from '../ports/work-store.port.js';

/** How long source_broll waits for a first index of the folder's videos. */
const FOOTAGE_WAIT_MS = 25_000;

export interface FootagePool {
  readonly picker: ShotPicker<FootageShot>;
  readonly words: readonly TimedWord[];
  /** The longest piece most shots hold. */
  readonly maxMs: number;
  readonly report: FootageReport;
}

/** Shots the plan's video visuals already show, so a new beat gets a different one. */
function shotsInPlan(shots: readonly FootageShot[], plan: EditPlan | undefined): string[] {
  const playing = (plan?.visuals ?? []).flatMap((v) => {
    const { video, startMs } = v.data as { video?: unknown; startMs?: unknown };
    return typeof video === 'string' && typeof startMs === 'number' ? [{ video, startMs }] : [];
  });
  return shots
    .filter((s) =>
      playing.some((p) => p.video === s.path && p.startMs >= s.startMs && p.startMs < s.endMs),
    )
    .map((s) => s.id);
}

const timed = (words: readonly TranscriptWord[]): TimedWord[] =>
  words.map((w) => ({ startMs: w.range.startMs, endMs: w.range.endMs }));

/** The folder's shots ready to hand out, or undefined when it has no footage. */
export async function footagePool(
  deps: { readonly work: WorkStore; readonly broll: BrollLibrary },
  at: { analysisId: string; planId?: string | undefined; signal?: AbortSignal | undefined },
): Promise<FootagePool | undefined> {
  if (deps.broll.footage === undefined) return undefined;
  const report = await deps.broll.footage({ waitMs: FOOTAGE_WAIT_MS, signal: at.signal });
  const shots = report.files.flatMap((f) => f.shots);
  if (shots.every((s) => s.soft)) return undefined;
  const stored = await deps.work.loadAnalysis(at.analysisId);
  if (!stored.ok) return undefined;
  const plan = at.planId === undefined ? undefined : await deps.work.loadPlan(at.planId);
  const used = shotsInPlan(shots, plan?.ok === true ? plan.value : undefined);
  const words = timed(stored.value.analysis.transcript.words);
  return {
    picker: createShotPicker(shots, used),
    words,
    maxMs: pieceMaxMs(shots.filter((s) => !s.soft)),
    report,
  };
}

export interface FootageSourced {
  readonly beat: DirectorBeat;
  readonly idea: BeatIdea;
  readonly status: 'ready' | 'needs';
  readonly visual?: Visual;
  /** The beat's later pieces, each with its own shot. */
  readonly more?: readonly Visual[];
  readonly shots?: readonly FootageShot[];
  readonly message?: string;
}

/** A muted `video` visual for one piece: the shot's kept band, wide footage on white. */
function pieceVisual(
  shot: FootageShot,
  at: { piece: BeatPiece; layout: 'full-screen' | 'split' },
): Visual {
  const { piece, layout } = at;
  const cropped = shot.crop.top > 0 || shot.crop.bottom > 0;
  const data = {
    video: shot.path,
    startMs: inPointMs(shot, piece.lengthMs),
    ...(cropped ? { crop: shot.crop } : {}),
    ...(shot.onWhite && layout === 'full-screen' ? { onWhite: true } : {}),
    ...(shot.sourceUrl === undefined ? {} : { sourceUrl: shot.sourceUrl }),
  };
  return {
    id: `broll-${String(piece.startWord)}`,
    template: 'video',
    anchor: { startWord: piece.startWord, endWord: piece.endWord },
    layout,
    data,
    theme: 'style-default',
  };
}

/** A picture beat cut into 1.5–3 s pieces, each a shot of the footage used once, muted. */
export function footageBeat(
  pool: FootagePool,
  at: { beat: DirectorBeat; idea: BeatIdea; query?: string | undefined },
): FootageSourced {
  const { beat, idea } = at;
  const layout = idea.treatment === 'cover' ? 'full-screen' : 'split';
  const text = at.query ?? idea.query ?? beat.text;
  const pieces = beatPieces(pool.words, { ...idea, maxMs: pool.maxMs });
  const placed = pieces.flatMap((piece) => {
    const shot = pool.picker.pick({ text, lengthMs: piece.lengthMs });
    return shot === undefined ? [] : [{ shot, visual: pieceVisual(shot, { piece, layout }) }];
  });
  const [first, ...rest] = placed;
  if (first === undefined)
    return {
      beat,
      idea,
      status: 'needs',
      message: 'no unused, sharp shot of your footage fits this line',
    };
  const short = pieces.length - placed.length;
  return {
    ...{ beat, idea, status: 'ready' as const, visual: first.visual },
    more: rest.map((p) => p.visual),
    shots: placed.map((p) => p.shot),
    ...(short === 0
      ? {}
      : {
          message: `${String(short)} of ${String(pieces.length)} pieces stay on the speaker: no unused, sharp shot fits them`,
        }),
  };
}
