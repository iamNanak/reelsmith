import { rankCandidates } from '../domain/broll-rank.js';
import type { BeatIdea, DirectorBeat } from '../domain/director-types.js';
import type { BrollCandidate, BrollLibrary, BrollThumbnail } from '../ports/broll-library.port.js';

/** A picture beat's result (a SourcedBeat). */
export interface PictureSourced {
  readonly beat: DirectorBeat;
  readonly idea: BeatIdea;
  readonly query: string;
  readonly status: 'pick' | 'needs' | 'failed';
  readonly candidates?: readonly BrollCandidate[];
  readonly matches?: readonly number[];
  readonly thumbnails?: readonly BrollThumbnail[];
  readonly message?: string;
}

/** Search this many times the pictures asked for, then keep the ones that name the words. */
const POOL = 3;
const MAX_POOL = 12;

export interface PictureRequest {
  readonly beat: DirectorBeat;
  readonly idea: BeatIdea;
  /** The agent's stricter search words, e.g. "cinema audience seats" for "the audience". */
  readonly query?: string | undefined;
  readonly perBeat: number;
  readonly signal?: AbortSignal | undefined;
}

function guessNote(query: string, best: number): string | undefined {
  if (best > 0) return undefined;
  return `no candidate's title or tags name "${query}": they are guesses. Look at the previews; if none shows it, call source_broll again with a stricter query (the setting and the thing, e.g. "cinema audience seats"), or skip`;
}

/**
 * Pictures for a beat: the user's folder, then CC0 / public domain; a wider pool ranked by how
 * many search words each title or tag names, with a preview of every one kept.
 */
export async function pictureBeat(
  broll: BrollLibrary,
  req: PictureRequest,
): Promise<PictureSourced> {
  const { beat, idea } = req;
  const query = req.query ?? idea.query ?? beat.text;
  const limit = Math.min(MAX_POOL, req.perBeat * POOL);
  const found = await broll.search(query, { limit, signal: req.signal });
  if (!found.ok) return { beat, idea, query, status: 'failed', message: found.error.message };
  // The literal type survives the spreads below.
  const needs = 'needs' as const;
  if (found.value.length === 0)
    return {
      ...{ beat, idea, query, status: needs },
      message: `no own or CC0 picture of "${query}": drop a picture in the B-roll folder, try a different query, pick an alternative, or skip`,
    };
  const ranked = rankCandidates(found.value, query).slice(0, req.perBeat);
  const candidates = ranked.map((r) => r.candidate);
  const thumbs = await Promise.all(
    candidates.map((c) => broll.thumbnail(c.id, { signal: req.signal })),
  );
  const note = guessNote(query, ranked[0]?.matches ?? 0);
  return {
    ...{ beat, idea, query, status: 'pick' as const, candidates },
    matches: ranked.map((r) => r.matches),
    thumbnails: thumbs.filter((t): t is BrollThumbnail => t !== undefined),
    ...(note === undefined ? {} : { message: note }),
  };
}

/** How to place a split-top run or a sequence once its pictures are picked: add_broll in revise. */
export function layoutPlaceHint(idea: BeatIdea): string {
  const anchor = `anchor: { startWord: ${String(idea.startWord)}, endWord: ${String(idea.endWord)} }`;
  const fetch = 'fetch the picks with get_broll and use their file paths (not its photo visuals); ';
  if (idea.broll?.layout === 'split-top') {
    return `${fetch}place with revise add_broll { layout: "split-top", path: <most striking picture>, extraPaths: [<the next one>], ${anchor} } (the top changes by 2 s)`;
  }
  return `${fetch}place with revise add_broll { layout: "sequence", path: <first picture>, extraPaths: [<1–11 more>], ${anchor} } (each holds 0.6 s or more)`;
}

/** A split-top run or sequence beat: picture candidates (perBeat covers its pictures) and how to place them. */
export async function layoutPictureBeat(
  broll: BrollLibrary,
  req: PictureRequest,
): Promise<PictureSourced> {
  const found = await pictureBeat(broll, req);
  if (found.status !== 'pick') return found;
  const hint = layoutPlaceHint(req.idea);
  return { ...found, message: found.message === undefined ? hint : `${found.message}; ${hint}` };
}
