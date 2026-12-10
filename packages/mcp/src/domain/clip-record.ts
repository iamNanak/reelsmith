import type { ClipCandidate } from './clip-candidates.js';
import type { ClipLength } from './clip-lengths.js';
import type { GradePart, PartGrade } from './virality.js';

/** What the agent writes back about a clip (update_clips). */
export interface ClipNotes {
  readonly title?: string;
  readonly description?: string;
  readonly hashtags?: readonly string[];
  /** What is on screen, keyed by keyframe time in ms (from clip_frames). */
  readonly scenes?: Readonly<Record<string, string>>;
  /** The agent's own order (1 = best); wins over the score when set. */
  readonly agentRank?: number;
}

/** A clip as saved in `.work/<analysisId>/clips.json`. */
export interface ClipRecord extends ClipNotes {
  readonly id: string;
  readonly startWord: number;
  readonly endWord: number;
  readonly startMs: number;
  readonly endMs: number;
  readonly score: number;
  /** Why the score sits below the parts' mean (a weak part pulled it down). */
  readonly scoreNote?: string;
  readonly grades: Readonly<Record<GradePart, PartGrade>>;
  readonly rank: number;
  readonly text: string;
  readonly length: ClipLength;
  readonly prompt?: string;
  /** Indexes of the shots the clip spans. */
  readonly shots: readonly number[];
}

export interface ClipsFile {
  readonly version: 1;
  readonly clips: readonly ClipRecord[];
}

/** The cover to make after a clip plan renders. */
export interface CoverInfo {
  /** Source time of the best-face keyframe. */
  readonly keyframeMs: number;
  readonly title?: string | undefined;
}

/** What a plan made by clip_to_plan is (`.work/<analysisId>/clip-plans.json`, by planId). */
export interface ClipPlanInfo {
  /** Its reels are named after the clip ("talk c12-87.mp4"), so clips of one video never clash. */
  readonly clipId: string;
  /** Absent when no cover was asked for. */
  readonly cover?: CoverInfo | undefined;
}

export function recordOf(
  clip: ClipCandidate,
  at: { length: ClipLength; prompt: string | undefined; shots: readonly number[] },
): ClipRecord {
  return {
    id: clip.id,
    startWord: clip.startWord,
    endWord: clip.endWord,
    startMs: clip.startMs,
    endMs: clip.endMs,
    score: clip.virality.score,
    ...(clip.virality.note === undefined ? {} : { scoreNote: clip.virality.note }),
    grades: clip.virality.grades,
    rank: clip.rank,
    text: clip.text,
    length: at.length,
    ...(at.prompt === undefined ? {} : { prompt: at.prompt }),
    shots: at.shots,
  };
}

/** New finds replace old records of the same id but keep what the agent wrote about them. */
export function mergeClips(
  saved: readonly ClipRecord[],
  found: readonly ClipRecord[],
): ClipRecord[] {
  const byId = new Map(saved.map((clip) => [clip.id, clip]));
  for (const clip of found) {
    const old = byId.get(clip.id);
    byId.set(clip.id, old === undefined ? clip : { ...notesOf(old), ...clip });
  }
  return [...byId.values()];
}

export function notesOf(clip: ClipNotes): ClipNotes {
  const { title, description, hashtags, scenes, agentRank } = clip;
  return {
    ...(title === undefined ? {} : { title }),
    ...(description === undefined ? {} : { description }),
    ...(hashtags === undefined ? {} : { hashtags }),
    ...(scenes === undefined ? {} : { scenes }),
    ...(agentRank === undefined ? {} : { agentRank }),
  };
}

/** The agent's order first (where set), then rank. */
export function byRank(a: ClipRecord, b: ClipRecord): number {
  const ar = a.agentRank ?? Number.POSITIVE_INFINITY;
  const br = b.agentRank ?? Number.POSITIVE_INFINITY;
  return ar - br || b.rank - a.rank || a.startMs - b.startMs;
}

/** Shots a span touches. */
export function shotsIn(
  shots: readonly { index: number; startMs: number; endMs: number }[],
  span: { startMs: number; endMs: number },
): number[] {
  return shots
    .filter((shot) => shot.startMs < span.endMs && shot.endMs > span.startMs)
    .map((shot) => shot.index);
}

/** One clip's update from the agent (update_clips). */
export interface ClipUpdate {
  readonly clipId: string;
  readonly title?: string | undefined;
  readonly description?: string | undefined;
  readonly hashtags?: readonly string[] | undefined;
  readonly scenes?: readonly { atMs: number; note: string }[] | undefined;
  readonly rank?: number | undefined;
}

/** "#Running", "running" → "#running"; spaces and punctuation dropped. */
export function hashtag(text: string): string {
  return `#${text.replace(/[^\p{L}\p{N}_]/gu, '').toLowerCase()}`;
}

function applyOne(clip: ClipRecord, update: ClipUpdate): ClipRecord {
  const scenes = { ...clip.scenes };
  for (const scene of update.scenes ?? [])
    scenes[String(Math.round(scene.atMs))] = scene.note.trim();
  const tags = update.hashtags?.map(hashtag).filter((tag) => tag.length > 1);
  return {
    ...clip,
    ...(update.title === undefined ? {} : { title: update.title.trim() }),
    ...(update.description === undefined ? {} : { description: update.description.trim() }),
    ...(tags === undefined ? {} : { hashtags: [...new Set(tags)] }),
    ...(update.scenes === undefined ? {} : { scenes }),
    ...(update.rank === undefined ? {} : { agentRank: update.rank }),
  };
}

/** The saved clips with the agent's updates; the ids it named that are not saved. */
export function applyClipUpdates(
  clips: readonly ClipRecord[],
  updates: readonly ClipUpdate[],
): { clips: ClipRecord[]; unknown: string[] } {
  const ids = new Set(clips.map((clip) => clip.id));
  const unknown = updates.map((u) => u.clipId).filter((id) => !ids.has(id));
  const next = clips.map((clip) =>
    updates.filter((u) => u.clipId === clip.id).reduce(applyOne, clip),
  );
  return { clips: next, unknown };
}
