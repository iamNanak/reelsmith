import {
  engineError,
  err,
  ok,
  type EditPlan,
  type EngineError,
  type Result,
  type Visual,
} from '@reelsmith/schema';
import { findBrollMoments, type BrollMoment } from '../domain/broll-moments.js';
import {
  brollContext,
  photoVisual,
  shortTitle,
  videoVisual,
  type BrollPick,
} from '../domain/broll-plan.js';
import type {
  BrollCandidate,
  BrollFile,
  BrollLibrary,
  BrollThumbnail,
} from '../ports/broll-library.port.js';
import type { ClipInspector } from '../ports/clip-inspector.port.js';
import type { WorkStore } from '../ports/work-store.port.js';

export interface BrollDeps {
  readonly work: WorkStore;
  readonly broll: BrollLibrary;
  /** Looks inside video B-roll; without it a clip plays from its start. */
  readonly clipInspector?: ClipInspector;
}

interface BrollSearch {
  readonly startWord: number;
  readonly endWord: number;
  readonly query: string;
}

export interface FindBrollRequest {
  readonly analysisId: string;
  readonly planId?: string | undefined;
  readonly max: number;
  readonly perMoment: number;
  /** The agent's own searches instead of the moments found by rule. */
  readonly searches?: readonly BrollSearch[] | undefined;
  /** Previews to send at most (two per moment). */
  readonly thumbnails: number;
  readonly signal?: AbortSignal | undefined;
}

export interface BrollMomentResult extends BrollSearch {
  readonly text: string;
  readonly reason: string;
  readonly candidates: readonly BrollCandidate[];
  /** Why this moment has no candidates, when a search failed. */
  readonly problem?: string;
}

export interface FoundBroll {
  readonly moments: readonly BrollMomentResult[];
  readonly thumbnails: readonly { readonly label: string; readonly thumbnail: BrollThumbnail }[];
}

async function loadPlan(
  deps: BrollDeps,
  planId?: string,
): Promise<Result<EditPlan | undefined, EngineError>> {
  if (planId === undefined) return ok(undefined);
  return deps.work.loadPlan(planId);
}

function ownMoments(
  words: readonly { text: string }[],
  searches: readonly BrollSearch[],
): Result<BrollMoment[], EngineError> {
  const bad = searches.find((s) => s.endWord < s.startWord || s.endWord >= words.length);
  if (bad !== undefined) {
    const last = String(words.length - 1);
    const message = `words ${String(bad.startWord)}–${String(bad.endWord)} are not in the transcript (0–${last}).`;
    return err(
      engineError(
        'BROLL_BAD_WORDS',
        message,
        'Use word indexes from analyze, startWord ≤ endWord.',
      ),
    );
  }
  return ok(
    searches.map((s) => ({
      ...s,
      text: words
        .slice(s.startWord, s.endWord + 1)
        .map((w) => w.text)
        .join(' '),
      reason: 'your search',
    })),
  );
}

/** Every moment's search at once; the library spaces its web calls out. */
async function searchAll(deps: BrollDeps, moments: readonly BrollMoment[], req: FindBrollRequest) {
  return Promise.all(
    moments.map(async (moment): Promise<BrollMomentResult> => {
      const found = await deps.broll.search(moment.query, {
        limit: req.perMoment,
        signal: req.signal,
      });
      if (found.ok) return { ...moment, candidates: found.value };
      return { ...moment, candidates: [], problem: found.error.message };
    }),
  );
}

async function previews(
  deps: BrollDeps,
  moments: readonly BrollMomentResult[],
  req: FindBrollRequest,
): Promise<FoundBroll['thumbnails']> {
  const wanted = moments
    .flatMap((m, i) =>
      m.candidates.slice(0, 2).map((c, j) => ({ c, label: `${String(i + 1)}${'ab'[j] ?? ''}` })),
    )
    .slice(0, req.thumbnails);
  const got = await Promise.all(
    wanted.map(async ({ c, label }) => ({
      label: `${label}. ${shortTitle(c.title)} (${c.id})`,
      thumbnail: await deps.broll.thumbnail(c.id, { signal: req.signal }),
    })),
  );
  return got.flatMap((g) =>
    g.thumbnail === undefined ? [] : [{ label: g.label, thumbnail: g.thumbnail }],
  );
}

/**
 * Lines worth a picture and matching CC0 / own pictures for each. Fails only when nothing
 * could be searched at all (unknown ids, bad word ranges, every search failing).
 */
export async function findBroll(
  deps: BrollDeps,
  req: FindBrollRequest,
): Promise<Result<FoundBroll, EngineError>> {
  const stored = await deps.work.loadAnalysis(req.analysisId);
  if (!stored.ok) return stored;
  const plan = await loadPlan(deps, req.planId);
  if (!plan.ok) return plan;
  const words = stored.value.analysis.transcript.words;
  const ctx = brollContext(words, plan.value);
  const moments =
    req.searches === undefined
      ? ok(findBrollMoments(ctx.words, { max: req.max, avoid: ctx.avoid, replace: ctx.replace }))
      : ownMoments(words, req.searches);
  if (!moments.ok) return moments;
  const results = await searchAll(deps, moments.value, req);
  const failed = results.find((r) => r.problem !== undefined);
  if (results.length > 0 && results.every((r) => r.problem !== undefined) && failed !== undefined) {
    return err(
      engineError(
        'BROLL_SEARCH_FAILED',
        failed.problem ?? '',
        'Check the internet connection and try again, or put pictures in your B-roll folder.',
      ),
    );
  }
  return ok({ moments: results, thumbnails: await previews(deps, results, req) });
}

export interface PickedBroll {
  readonly pick: BrollPick;
  readonly file?: BrollFile;
  readonly visual?: Visual;
  readonly problem?: EngineError;
  /** Worth telling the agent, e.g. a clip shorter than its line. */
  readonly note?: string;
}

export interface GetBrollRequest {
  readonly picks: readonly BrollPick[];
  /** With it, each clip's liveliest stretch is sized to its line's spoken length. */
  readonly analysisId?: string | undefined;
  readonly signal?: AbortSignal | undefined;
}

/** A line's time on screen when the words' times are not known. */
const DEFAULT_SPAN_MS = 4000;
const MIN_SPAN_MS = 1000;

async function spanOf(
  deps: BrollDeps,
  analysisId: string | undefined,
): Promise<(pick: BrollPick) => number> {
  const stored = analysisId === undefined ? undefined : await deps.work.loadAnalysis(analysisId);
  if (stored?.ok !== true) return () => DEFAULT_SPAN_MS;
  const words = stored.value.analysis.transcript.words;
  return (pick) => {
    const first = words[pick.startWord]?.range.startMs;
    const last = words[pick.endWord]?.range.endMs;
    if (first === undefined || last === undefined) return DEFAULT_SPAN_MS;
    return Math.max(MIN_SPAN_MS, last - first);
  };
}

async function clipPick(
  deps: BrollDeps,
  picked: { pick: BrollPick; file: BrollFile; spanMs: number },
  signal: AbortSignal | undefined,
): Promise<PickedBroll> {
  const { pick, file, spanMs } = picked;
  const looked = await deps.clipInspector?.inspect({ path: file.path, spanMs, signal });
  if (looked !== undefined && !looked.ok) return { pick, problem: looked.error };
  const info = looked?.value;
  const shape = { path: file.path, ...(info === undefined ? {} : info) };
  const visual = videoVisual(pick, shape, info?.startMs ?? 0);
  if (info === undefined || info.durationMs >= spanMs) return { pick, file, visual };
  const seconds = (ms: number): string => (ms / 1000).toFixed(1);
  const note = `the clip is ${seconds(info.durationMs)} s, the line ${seconds(spanMs)} s: its last frame holds`;
  return { pick, file, visual, note };
}

/**
 * Each picked picture or clip on disk with its `photo` or `video` visual, fetched side by
 * side; a failed pick says why.
 */
export async function getBroll(deps: BrollDeps, req: GetBrollRequest): Promise<PickedBroll[]> {
  const span = await spanOf(deps, req.analysisId);
  return Promise.all(
    req.picks.map(async (pick, i): Promise<PickedBroll> => {
      const file = await deps.broll.fetch(pick.id, { signal: req.signal });
      if (!file.ok) return { pick, problem: file.error };
      if (file.value.candidate.video === true) {
        return clipPick(deps, { pick, file: file.value, spanMs: span(pick) }, req.signal);
      }
      const { width, height } = file.value.candidate;
      const shape = {
        path: file.value.path,
        ...(width === undefined ? {} : { width }),
        ...(height === undefined ? {} : { height }),
      };
      return { pick, file: file.value, visual: photoVisual(pick, shape, i) };
    }),
  );
}
