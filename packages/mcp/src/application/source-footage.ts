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
import type { ShotCrop } from '../domain/footage-frame.js';
import { REEL_FRAME } from '../domain/footage-framing.js';
import { clearOfText } from '../domain/footage-text.js';
import type { BrollLibrary, FootageReport, FootageShot } from '../ports/broll-library.port.js';
import type { WorkStore } from '../ports/work-store.port.js';

/** How long source_broll waits for a first index of the folder's videos. */
const FOOTAGE_WAIT_MS = 25_000;

export interface FootagePool {
  readonly picker: ShotPicker<FootageShot>;
  /** Burned-in text at a few moments of a file; absent when nothing can look. */
  readonly findText?: BrollLibrary['findText'];
  readonly signal?: AbortSignal | undefined;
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
    ...(deps.broll.findText === undefined
      ? {}
      : { findText: (req) => deps.broll.findText?.(req) ?? Promise.resolve(undefined) }),
    signal: at.signal,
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

/** A muted `video` visual for one piece: the window's crop, wide footage on white. */
function pieceVisual(
  shot: FootageShot,
  at: { piece: BeatPiece; layout: Layout; startMs: number; crop: ShotCrop },
): Visual {
  const { piece, layout, crop } = at;
  const data = {
    video: shot.path,
    startMs: at.startMs,
    ...(crop.top > 0 || crop.bottom > 0 ? { crop } : {}),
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

type Layout = 'full-screen' | 'split';

/** Shots tried per piece before it stays on the speaker; each check decodes three frames. */
const MAX_TRIES = 6;
/** First and last frames are read this far inside the window, clear of a cut. */
const INSET_MS = 40;
const SPLIT_BOX = { width: 1080, height: 960 };

type Cleared = { crop: ShotCrop } | 'text' | 'unchecked';

/**
 * The window's crop once its first, middle and last frames are clear of burned-in text; a
 * title card keeps its text (the line names it). 'text' drops the window.
 */
async function clearWindow(
  pool: FootagePool,
  at: { shot: FootageShot; startMs: number; lengthMs: number; layout: Layout },
): Promise<Cleared> {
  const { shot, startMs, lengthMs } = at;
  if (shot.title || pool.findText === undefined) return { crop: shot.crop };
  const atMs = [startMs + INSET_MS, startMs + lengthMs / 2, startMs + lengthMs - INSET_MS];
  const size = { width: shot.width, height: shot.height };
  const seen = await pool.findText({ path: shot.path, atMs, size, signal: pool.signal });
  if (seen === undefined) return 'unchecked';
  const crop = clearOfText({
    crop: shot.crop,
    texts: seen.flat(),
    source: size,
    box: at.layout === 'full-screen' ? REEL_FRAME : SPLIT_BOX,
    maxUpscale: pool.report.maxUpscale,
  });
  return crop === undefined ? 'text' : { crop };
}

interface Placed {
  readonly shot: FootageShot;
  readonly visual: Visual;
}

/** The next unused shot whose window is clear of text, trying a few; counts what it drops. */
async function placePiece(
  pool: FootagePool,
  at: { piece: BeatPiece; layout: Layout; text: string; tally: Tally },
): Promise<Placed | undefined> {
  const { piece, layout, tally } = at;
  for (let tries = 0; tries < MAX_TRIES; tries += 1) {
    const shot = pool.picker.pick({ text: at.text, lengthMs: piece.lengthMs });
    if (shot === undefined) return undefined;
    const startMs = inPointMs(shot, piece.lengthMs);
    const cleared = await clearWindow(pool, { shot, startMs, lengthMs: piece.lengthMs, layout });
    if (cleared === 'text') {
      tally.text += 1;
      continue;
    }
    if (cleared === 'unchecked') tally.unchecked = true;
    const crop = cleared === 'unchecked' ? shot.crop : cleared.crop;
    return { shot, visual: pieceVisual(shot, { piece, layout, startMs, crop }) };
  }
  return undefined;
}

interface Tally {
  text: number;
  unchecked: boolean;
}

function beatMessage(at: { short: number; pieces: number; tally: Tally }): string | undefined {
  const notes = [
    at.short === 0
      ? ''
      : `${String(at.short)} of ${String(at.pieces)} pieces stay on the speaker: no unused, sharp, text-free shot fits them`,
    at.tally.text === 0
      ? ''
      : `${String(at.tally.text)} shots dropped for burned-in text (subtitles, captions, banners)`,
    at.tally.unchecked ? 'burned-in text not checked: needs macOS and reelsmith-vision' : '',
  ].filter((n) => n !== '');
  return notes.length === 0 ? undefined : notes.join('; ');
}

/** A picture beat cut into 1.5–3 s pieces, each a shot of the footage used once, muted. */
export async function footageBeat(
  pool: FootagePool,
  at: { beat: DirectorBeat; idea: BeatIdea; query?: string | undefined },
): Promise<FootageSourced> {
  const { beat, idea } = at;
  const layout = idea.treatment === 'cover' ? 'full-screen' : 'split';
  const text = at.query ?? idea.query ?? beat.text;
  const pieces = beatPieces(pool.words, { ...idea, maxMs: pool.maxMs });
  const tally: Tally = { text: 0, unchecked: false };
  const placed: Placed[] = [];
  for (const piece of pieces) {
    const got = await placePiece(pool, { piece, layout, text, tally });
    if (got !== undefined) placed.push(got);
  }
  const message = beatMessage({
    short: pieces.length - placed.length,
    pieces: pieces.length,
    tally,
  });
  const [first, ...rest] = placed;
  if (first === undefined)
    return {
      beat,
      idea,
      status: 'needs',
      message: message ?? 'no shot of your footage fits this line',
    };
  return {
    ...{ beat, idea, status: 'ready' as const, visual: first.visual },
    more: rest.map((p) => p.visual),
    shots: placed.map((p) => p.shot),
    ...(message === undefined ? {} : { message }),
  };
}
