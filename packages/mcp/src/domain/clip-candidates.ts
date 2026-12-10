import type { TimeRange, TranscriptWord } from '@reelsmith/schema';
import { nearlySame, shinglesOf } from './clip-dedupe.js';
import { lengthBand, lengthFit, type ClipLength } from './clip-lengths.js';
import type { VisualSignals } from './clip-signals.js';
import type { LoudnessTrack } from './loudness.js';
import { sentencesOf, spanTimes, type Sentence, type SpanEdges } from './clip-sentences.js';
import { topicMatch, type TopicMatch } from './clip-topic.js';
import {
  DEFAULT_WEIGHTS,
  scoreClip,
  type ViralityScore,
  type ViralityWeights,
} from './virality.js';

export interface ClipRequest {
  readonly length: ClipLength;
  readonly maxClips: number;
  /** Stemmed topic words from the prompt (topicKeywords); empty for none. */
  readonly keywords: readonly string[];
  readonly weights?: ViralityWeights;
  /** Default false: clips never share a moment of the source. */
  readonly allowOverlap?: boolean;
  /** The source's loudness, shots and face track; what is absent scores as UNKNOWN. */
  readonly signals?: ClipSignals;
}

export interface ClipSignals extends VisualSignals {
  readonly loudness?: LoudnessTrack | undefined;
}

export interface ClipCandidate {
  /** `c<startWord>-<endWord>`: stable for the same analysis. */
  readonly id: string;
  readonly startWord: number;
  readonly endWord: number;
  /** Source times, already padded to whole words. */
  readonly startMs: number;
  readonly endMs: number;
  readonly virality: ViralityScore;
  /** Score plus small boosts for length fit and topic; what the list is sorted by. */
  readonly rank: number;
  readonly topic?: TopicMatch;
  readonly text: string;
}

/** A span left out because it says nearly the same words as a clip already picked. */
export interface SkippedRepeat {
  readonly id: string;
  readonly sameAs: string;
}

export interface ClipSearch {
  readonly clips: readonly ClipCandidate[];
  /** Repeats of picked clips (a talk given twice, a re-uploaded segment), best first. */
  readonly duplicates: readonly SkippedRepeat[];
  /** How many sentence-bounded spans fit the length band. */
  readonly considered: number;
  /** True when the prompt's topic was heard nowhere, so clips are ranked by score alone. */
  readonly topicUnheard: boolean;
}

/** Whole sentences, never starting on a filler ("Um, your first…" starts at "your"). */
function firstSpoken(words: readonly TranscriptWord[], sentence: Sentence): number | undefined {
  for (let i = sentence.startWord; i <= sentence.endWord; i++) {
    if (words[i]?.filler === false) return i;
  }
  return undefined;
}

const STARTS_LOWER = /^[^\p{L}]*\p{Ll}/u;

/**
 * A clip opens on a capital, or at the very start: a lowercase opening ("started with…",
 * "it's released on…") is the middle of a sentence even when whisper put a full stop or a
 * pause before it. Scripts without case always pass.
 */
function opensCleanly(
  words: readonly TranscriptWord[],
  before: Sentence | undefined,
  startWord: number,
): boolean {
  return before === undefined || !STARTS_LOWER.test(words[startWord]?.text.trim() ?? '');
}

interface Span {
  readonly startWord: number;
  readonly endWord: number;
  readonly times: TimeRange;
  readonly complete: boolean;
}

/** Every run of whole sentences whose padded length fits the band. */
export function sentenceSpans(edges: SpanEdges, length: ClipLength): Span[] {
  const band = lengthBand(length);
  const sentences = sentencesOf(edges.words);
  const spans: Span[] = [];
  sentences.forEach((first, a) => {
    const startWord = firstSpoken(edges.words, first);
    if (startWord === undefined || !opensCleanly(edges.words, sentences[a - 1], startWord)) return;
    for (let b = a; b < sentences.length; b++) {
      const last = sentences[b];
      if (last === undefined) break;
      const times = spanTimes(edges, { startWord, endWord: last.endWord });
      const duration = times.endMs - times.startMs;
      if (duration > band.maxMs) break;
      if (duration >= band.minMs) {
        spans.push({ startWord, endWord: last.endWord, times, complete: last.complete });
      }
    }
  });
  return spans;
}

function textOf(words: readonly TranscriptWord[]): string {
  return words.map((word) => word.text.trim()).join(' ');
}

function candidate(edges: SpanEdges, span: Span, req: ClipRequest): ClipCandidate {
  const words = edges.words.slice(span.startWord, span.endWord + 1);
  const topic = req.keywords.length === 0 ? undefined : topicMatch(req.keywords, words);
  const virality = scoreClip(
    {
      ...req.signals,
      words,
      ...span.times,
      endsComplete: span.complete,
      ...(topic === undefined ? {} : { topic }),
    },
    req.weights ?? DEFAULT_WEIGHTS,
  );
  const fit = lengthFit(lengthBand(req.length), span.times.endMs - span.times.startMs);
  const rank = virality.score + 8 * fit + 20 * (topic?.coverage ?? 0);
  return {
    id: `c${String(span.startWord)}-${String(span.endWord)}`,
    startWord: span.startWord,
    endWord: span.endWord,
    ...span.times,
    virality,
    rank: Math.round(rank * 10) / 10,
    ...(topic === undefined ? {} : { topic }),
    text: textOf(words),
  };
}

function overlaps(a: TimeRange, b: TimeRange, allowOverlap: boolean): boolean {
  const shared = Math.min(a.endMs, b.endMs) - Math.max(a.startMs, b.startMs);
  if (shared <= 0) return false;
  if (!allowOverlap) return true;
  const shorter = Math.min(a.endMs - a.startMs, b.endMs - b.startMs);
  return shared > shorter / 2;
}

/**
 * The best clips of a transcript: sentence-bounded spans in the length band, scored and
 * ranked, then picked best-first so no two share a moment (or, with allowOverlap, more than
 * half of the shorter one) and no two say nearly the same words (repeated content). A prompt's topic boosts clips that cover it and drops clips that
 * miss it, unless no clip covers it at all.
 */
export function findClipCandidates(edges: SpanEdges, req: ClipRequest): ClipSearch {
  const all = sentenceSpans(edges, req.length).map((span) => candidate(edges, span, req));
  const onTopic = all.filter((clip) => (clip.topic?.coverage ?? 0) > 0);
  const topicUnheard = req.keywords.length > 0 && onTopic.length === 0;
  const pool = req.keywords.length > 0 && !topicUnheard ? onTopic : all;
  const sorted = [...pool].sort((a, b) => b.rank - a.rank || a.startMs - b.startMs);
  const { picked, duplicates } = pickDistinct(sorted, req);
  return { clips: picked, duplicates, considered: all.length, topicUnheard };
}

/** Best first: no shared moment (overlap rule) and no near-identical words (repeat rule). */
function pickDistinct(sorted: readonly ClipCandidate[], req: ClipRequest) {
  const picked: ClipCandidate[] = [];
  const runs = new Map<string, ReadonlySet<string>>();
  const duplicates: SkippedRepeat[] = [];
  for (const clip of sorted) {
    if (picked.length >= req.maxClips) break;
    if (picked.some((other) => overlaps(other, clip, req.allowOverlap === true))) continue;
    const mine = shinglesOf(clip.text);
    const same = picked.find((other) => nearlySame(runs.get(other.id) ?? new Set(), mine));
    if (same !== undefined) {
      duplicates.push({ id: clip.id, sameAs: same.id });
      continue;
    }
    runs.set(clip.id, mine);
    picked.push(clip);
  }
  return { picked, duplicates };
}
