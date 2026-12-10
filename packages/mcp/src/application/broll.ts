import {
  engineError,
  err,
  ok,
  type EditPlan,
  type EngineError,
  type Result,
  type TranscriptWord,
} from '@reelsmith/schema';
import { featuredSpans, fitBrollSpans, type BrollRoom } from '../domain/broll-fit.js';
import { findBrollMoments, type BrollMoment } from '../domain/broll-moments.js';
import { brollContext, photoVisual, shortTitle, type BrollPick } from '../domain/broll-plan.js';
import type {
  BrollCandidate,
  BrollFile,
  BrollLibrary,
  BrollThumbnail,
} from '../ports/broll-library.port.js';
import type { WorkStore } from '../ports/work-store.port.js';

export interface BrollDeps {
  readonly work: WorkStore;
  readonly broll: BrollLibrary;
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

/** The agent's searches (slid clear of the plan's cues and visuals), else the lines found by rule. */
function momentsFor(
  words: readonly TranscriptWord[],
  plan: EditPlan | undefined,
  req: FindBrollRequest,
): Result<BrollMoment[], EngineError> {
  if (req.searches !== undefined) {
    const room = roomOf(words, plan);
    return ownMoments(words, room === undefined ? req.searches : fitBrollSpans(room, req.searches));
  }
  const ctx = brollContext(words, plan);
  const avoid = [...ctx.avoid, ...(plan === undefined ? [] : featuredSpans(plan))];
  return ok(findBrollMoments(ctx.words, { max: req.max, avoid, replace: ctx.replace }));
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
  const moments = momentsFor(stored.value.analysis.transcript.words, plan.value, req);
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

/** Where a picture has room in the plan: clear of its featured cues and visuals (broll-fit). */
function roomOf(
  words: readonly TranscriptWord[],
  plan: EditPlan | undefined,
): BrollRoom | undefined {
  if (plan === undefined) return undefined;
  const ctx = brollContext(words, plan);
  const taken = (plan.visuals ?? []).map((v) => v.anchor);
  return { words: ctx.words, cues: featuredSpans(plan), taken };
}

export interface PickedBroll {
  readonly pick: BrollPick;
  /** The words the agent asked for, when the picture was slid off a cue or another picture. */
  readonly askedWords?: { readonly startWord: number; readonly endWord: number };
  readonly file?: BrollFile;
  readonly visual?: ReturnType<typeof photoVisual>;
  readonly problem?: EngineError;
}

/** The picks slid clear of the plan's featured cues and visuals; as asked without a plan. */
async function fittedPicks(
  deps: BrollDeps,
  req: { readonly picks: readonly BrollPick[]; readonly planId?: string | undefined },
): Promise<Result<BrollPick[], EngineError>> {
  if (req.planId === undefined) return ok([...req.picks]);
  const plan = await deps.work.loadPlan(req.planId);
  if (!plan.ok) return plan;
  const stored = await deps.work.loadAnalysis(plan.value.source.analysisId);
  if (!stored.ok) return stored;
  const room = roomOf(stored.value.analysis.transcript.words, plan.value);
  return ok(room === undefined ? [...req.picks] : fitBrollSpans(room, req.picks));
}

/** Each picked picture on disk with its `photo` visual, fetched side by side; a failed pick says why. */
export async function getBroll(
  deps: BrollDeps,
  req: {
    readonly picks: readonly BrollPick[];
    readonly planId?: string | undefined;
    readonly signal?: AbortSignal | undefined;
  },
): Promise<Result<PickedBroll[], EngineError>> {
  const fitted = await fittedPicks(deps, req);
  if (!fitted.ok) return fitted;
  return ok(
    await Promise.all(
      fitted.value.map(async (pick, i): Promise<PickedBroll> => {
        const asked = req.picks[i];
        const moved =
          asked !== undefined && asked.startWord !== pick.startWord
            ? { askedWords: { startWord: asked.startWord, endWord: asked.endWord } }
            : {};
        const file = await deps.broll.fetch(pick.id, { signal: req.signal });
        if (!file.ok) return { pick, ...moved, problem: file.error };
        const { width, height } = file.value.candidate;
        const shape = {
          path: file.value.path,
          ...(width === undefined ? {} : { width }),
          ...(height === undefined ? {} : { height }),
        };
        return { pick, ...moved, file: file.value, visual: photoVisual(pick, shape, i) };
      }),
    ),
  );
}
