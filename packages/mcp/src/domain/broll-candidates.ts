import {
  type Candidate,
  type CandidateFlag,
  type CandidatePlatform,
  type CandidateUse,
  daysBetween,
  RESEARCH_GOALS,
  type ResearchBeat,
} from './broll-research.js';

/** What the agent logs for one candidate it found. */
export interface CandidateInput {
  readonly beat: string;
  readonly platform: CandidatePlatform;
  readonly source: string;
  readonly creator: string;
  readonly title: string;
  readonly proves: string;
  readonly showsClaim: boolean;
  readonly publishedAt?: string | undefined;
  readonly durationSec?: number | undefined;
  readonly characters?: readonly string[] | undefined;
}

const YOUTUBE_ID = /(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/)([\w-]{11})/u;
const X_STATUS = /(?:x|twitter)\.com\/[^/]+\/status\/(\d+)/u;

/** One key per video, whatever URL form it was found under. */
export function sourceKeyOf(source: string): string {
  const yt = YOUTUBE_ID.exec(source);
  if (yt?.[1] !== undefined) return `youtube:${yt[1]}`;
  const x = X_STATUS.exec(source);
  if (x?.[1] !== undefined) return `x:${x[1]}`;
  if (source.startsWith('/') || /^[A-Za-z]:[\\/]/u.test(source)) return `file:${source}`;
  return source
    .replace(/[?#].*$/u, '')
    .replace(/\/$/u, '')
    .toLowerCase();
}

function dateFlags(beat: ResearchBeat, input: CandidateInput, day: string): CandidateFlag[] {
  if (input.publishedAt === undefined) return beat.role === 'hook' ? ['date-unknown'] : [];
  const age = daysBetween(input.publishedAt, day);
  if (age === undefined) return ['date-unknown'];
  const flags: CandidateFlag[] = [];
  if (age > RESEARCH_GOALS.staleDays) flags.push('stale');
  if (beat.role === 'hook' && age > RESEARCH_GOALS.trendingDays) flags.push('hook-not-trending');
  return flags;
}

function lower(list: readonly string[]): string[] {
  return list.map((c) => c.trim().toLowerCase()).filter((c) => c !== '');
}

function reuseFlags(
  input: CandidateInput,
  key: string,
  before: readonly Candidate[],
): { flags: CandidateFlag[]; notes: string[] } {
  const others = before.filter((c) => c.beat !== input.beat);
  const sameSource = others.filter((c) => c.sourceKey === key);
  const mine = new Set(lower(input.characters ?? []));
  const sameCharacter = others.filter((c) => lower(c.characters).some((ch) => mine.has(ch)));
  const flags: CandidateFlag[] = [];
  const notes: string[] = [];
  if (sameSource.length > 0) {
    flags.push('reused-source');
    notes.push(`same video as ${sameSource.map((c) => c.id).join(', ')}: pick a different shot`);
  }
  if (sameCharacter.length > 0) {
    flags.push('same-character');
    notes.push(`same on-screen character as ${sameCharacter.map((c) => c.id).join(', ')}`);
  }
  return { flags, notes };
}

function claimNote(beat: ResearchBeat, use: CandidateUse): string[] {
  if (use === 'claim' || beat.role === 'context') return [];
  return [
    `does not show "${beat.mustShow.thing}" doing it: it may set the scene, never carry the claim`,
  ];
}

/**
 * A logged candidate with the method's checks: footage that does not show the claimed effect
 * only sets the scene; a video or character already used on another beat is flagged; old or
 * undated footage is flagged (missing dates stay unknown, never assumed fresh).
 */
export function checkCandidate(req: {
  readonly input: CandidateInput;
  readonly beat: ResearchBeat;
  readonly before: readonly Candidate[];
  readonly day: string;
}): Candidate {
  const { input, beat, before, day } = req;
  const key = sourceKeyOf(input.source);
  const use: CandidateUse = input.showsClaim ? 'claim' : 'scene-only';
  const reuse = reuseFlags(input, key, before);
  return {
    id: `c${String(before.length + 1)}`,
    beat: input.beat,
    platform: input.platform,
    source: input.source,
    sourceKey: key,
    creator: input.creator,
    title: input.title,
    proves: input.proves,
    showsClaim: input.showsClaim,
    ...(input.publishedAt === undefined ? {} : { publishedAt: input.publishedAt }),
    ...(input.durationSec === undefined ? {} : { durationSec: input.durationSec }),
    characters: input.characters ?? [],
    use,
    flags: [...dateFlags(beat, input, day), ...reuse.flags],
    notes: [...claimNote(beat, use), ...reuse.notes],
  };
}

/** How far the log is from the method's goals. */
export function candidateCoverage(
  beats: readonly ResearchBeat[],
  candidates: readonly Candidate[],
): { distinct: number; goal: number; claimBeatsWithout: string[]; hookReady: boolean } {
  const distinct = new Set(candidates.map((c) => c.sourceKey)).size;
  const proven = new Set(candidates.filter((c) => c.use === 'claim').map((c) => c.beat));
  const claimBeatsWithout = beats
    .filter((b) => b.role === 'claim' && !proven.has(b.id))
    .map((b) => b.id);
  const hookIds = new Set(beats.filter((b) => b.role === 'hook').map((b) => b.id));
  const hookReady = candidates.some(
    (c) =>
      hookIds.has(c.beat) &&
      c.use === 'claim' &&
      !c.flags.includes('hook-not-trending') &&
      !c.flags.includes('date-unknown'),
  );
  return { distinct, goal: RESEARCH_GOALS.distinctClips, claimBeatsWithout, hookReady };
}
