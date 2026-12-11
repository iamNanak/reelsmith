import type { TranscriptWord } from '@reelsmith/schema';
import type { TopicMatch } from './clip-topic.js';
import type { LoudnessTrack } from './loudness.js';
import type { VisualSignals } from './clip-signals.js';
import { bareWord, isContentWord, isNumberWord, isProperNoun } from './word-kinds.js';

/** One graded part: points 0–100 (undefined when not scored) and why, in one line. */
export interface PartResult {
  readonly points: number | undefined;
  readonly reason: string;
}

/**
 * The facts a clip is scored on: its words in order, its source span and how it ends, plus the
 * source's loudness, shots and face track when known (absent: that part is UNKNOWN).
 */
export interface ClipFacts extends VisualSignals {
  readonly words: readonly TranscriptWord[];
  readonly startMs: number;
  readonly endMs: number;
  readonly endsComplete: boolean;
  /** Only when the request had topic words. */
  readonly topic?: TopicMatch;
  readonly loudness?: LoudnessTrack | undefined;
}

const HOOK_MS = 3_000;
/** The first word should land within this of the clip's start (dead air loses the swipe). */
const LATE_FIRST_WORD_MS = 700;
/** A gap this long inside the hook reads as a still, silent opening. */
const HOOK_STILL_MS = 600;
const LONG_PAUSE_MS = 700;
const QUESTION_STARTS = new Set(
  'why how what who when where which did do does is are can should would ever'.split(' '),
);
/** Opening on one of these sounds like the middle of a thought. */
const DANGLING_STARTS = new Set(['and', 'but', 'so', 'because', 'or', 'also', 'then']);
const CLAIM_WORDS = new Set(
  `never always best worst secret secrets mistake mistakes nobody everyone everybody biggest
  only truth wrong stop must free fastest easiest hardest real proven guaranteed changed`
    .split(/\s+/u)
    .filter((word) => word !== ''),
);
const HOW_TO_WORDS = new Set(
  `how step steps tip tips use try avoid stop start build make fix learn save grow mistake
  mistakes secret rule rules way ways because reason reasons why first second third lesson`
    .split(/\s+/u)
    .filter((word) => word !== ''),
);

const clamp = (points: number): number => Math.max(0, Math.min(100, Math.round(points)));
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

function hookSignals(words: readonly TranscriptWord[]): string[] {
  const bare = words.map((word) => bareWord(word.text));
  const found: string[] = [];
  const question =
    words.some((word) => word.text.includes('?')) || QUESTION_STARTS.has(bare[0] ?? '');
  if (question) found.push('question');
  if (words.some((word) => isNumberWord(word.text))) found.push('number');
  if (bare.some((word) => CLAIM_WORDS.has(word))) found.push('strong claim');
  if (words.some((_, i) => isProperNoun(words, i))) found.push('name');
  if (bare.some((word) => word === 'you' || word === 'your')) found.push('talks to "you"');
  return found;
}

const SIGNAL_POINTS: Readonly<Record<string, number>> = {
  question: 15,
  number: 15,
  'strong claim': 12,
  name: 8,
  'talks to "you"': 8,
};

function paceBonus(wordsPerSecond: number): number {
  if (wordsPerSecond >= 2.5) return 12;
  if (wordsPerSecond >= 2) return 8;
  return wordsPerSecond >= 1.5 ? 3 : -5;
}

function longestGap(words: readonly TranscriptWord[]): number {
  return words.slice(1).reduce((gap, word, i) => {
    const before = words[i];
    return before === undefined ? gap : Math.max(gap, word.range.startMs - before.range.endMs);
  }, 0);
}

interface HookFacts {
  readonly signals: readonly string[];
  readonly wps: number;
  readonly delay: number;
  readonly still: number;
  readonly fillers: number;
  /** The opening word when it sounds mid-thought ("and"), else undefined. */
  readonly dangling: string | undefined;
}

function hookFacts(facts: ClipFacts): HookFacts {
  const hook = facts.words.filter((word) => word.range.startMs < facts.startMs + HOOK_MS);
  const spoken = hook.filter((word) => !word.filler);
  const opening = bareWord(spoken[0]?.text ?? '');
  return {
    signals: hookSignals(spoken),
    wps: spoken.length / (HOOK_MS / 1000),
    delay: (hook[0]?.range.startMs ?? facts.startMs + HOOK_MS) - facts.startMs,
    still: longestGap(hook),
    fillers: hook.length - spoken.length,
    dangling: DANGLING_STARTS.has(opening) ? opening : undefined,
  };
}

function hookPoints(h: HookFacts): number {
  const signals = h.signals.reduce((sum, signal) => sum + (SIGNAL_POINTS[signal] ?? 0), 0);
  const late = h.delay > LATE_FIRST_WORD_MS ? 15 : 0;
  const still = h.still > HOOK_STILL_MS ? 10 : 0;
  const dangling = h.dangling === undefined ? 0 : 10;
  return 45 + signals + paceBonus(h.wps) - late - still - 8 * h.fillers - dangling;
}

function hookIssues(h: HookFacts): string[] {
  const plural = h.fillers > 1 ? 's' : '';
  return [
    h.delay > LATE_FIRST_WORD_MS ? `first word only at ${seconds(h.delay)}` : '',
    h.still > HOOK_STILL_MS ? `${seconds(h.still)} silent gap` : '',
    h.fillers > 0 ? `${String(h.fillers)} filler${plural}` : '',
    h.dangling === undefined ? '' : `opens mid-thought ("${h.dangling}")`,
  ].filter((issue) => issue !== '');
}

/** Hook: the first 3 s. What grabs (question, number, claim, name, "you"), pace, dead air. */
export function hookPart(facts: ClipFacts): PartResult {
  const h = hookFacts(facts);
  const opener = h.signals.length === 0 ? 'no question, number or claim' : h.signals.join(', ');
  const issues = hookIssues(h);
  const tail = issues.length === 0 ? '' : `; ${issues.join(', ')}`;
  return {
    points: clamp(hookPoints(h)),
    reason: `${opener} in the first 3 s; ${h.wps.toFixed(1)} words/s${tail}`,
  };
}

/** Back-to-back repeats: "I I", "we went we went", the marks of a retake. */
export function repeatCount(words: readonly TranscriptWord[]): number {
  const bare = words.filter((word) => !word.filler).map((word) => bareWord(word.text));
  let repeats = 0;
  for (let i = 0; i < bare.length - 1; i++) {
    const one = bare[i] !== '' && bare[i] === bare[i + 1];
    const two = i < bare.length - 3 && bare[i] === bare[i + 2] && bare[i + 1] === bare[i + 3];
    if (one || two) repeats += 1;
  }
  return repeats;
}

/** Below this many spoken words per second over the whole clip, it is mostly silence. */
export const SPARSE_WORDS_PER_SECOND = 1.6;
const SPARSE_POINTS_PER_WPS = 50;

/** Points lost for a near-silent span (a whisper loop's leftover: 17 words over 47 s). */
function sparseness(facts: ClipFacts): { penalty: number; note: string } {
  const spoken = facts.words.filter((word) => !word.filler).length;
  const wps = spoken / Math.max(1, (facts.endMs - facts.startMs) / 1000);
  if (wps >= SPARSE_WORDS_PER_SECOND) return { penalty: 0, note: '' };
  const penalty = Math.min(60, (SPARSE_WORDS_PER_SECOND - wps) * SPARSE_POINTS_PER_WPS);
  return { penalty, note: `only ${wps.toFixed(1)} words/s over the clip (mostly silence)` };
}

/**
 * Flow: fillers, long pauses, retake-like repeats, whether it ends on a full sentence and
 * whether the clip is mostly silence (words per second over the whole span).
 */
export function flowPart(facts: ClipFacts): PartResult {
  const { words } = facts;
  const fillers = words.filter((word) => word.filler).length;
  const pauses = words
    .slice(1)
    .filter(
      (word, i) =>
        word.range.startMs - (words[i]?.range.endMs ?? word.range.startMs) >= LONG_PAUSE_MS,
    ).length;
  const repeats = repeatCount(words);
  const fillerRate = words.length === 0 ? 0 : fillers / words.length;
  const sparse = sparseness(facts);
  const points =
    100 -
    sparse.penalty -
    Math.min(40, fillerRate * 400) -
    Math.min(30, 6 * pauses) -
    Math.min(30, 10 * repeats) -
    (facts.endsComplete ? 0 : 20);
  const parts = [
    `${String(fillers)} filler${fillers === 1 ? '' : 's'} in ${String(words.length)} words`,
    `${String(pauses)} long pause${pauses === 1 ? '' : 's'}`,
    repeats === 0 ? 'no retakes' : `${String(repeats)} repeat${repeats === 1 ? '' : 's'}`,
    facts.endsComplete ? 'ends on a full sentence' : 'ends without a full stop',
    sparse.note,
  ].filter((part) => part !== '');
  return { points: clamp(points), reason: parts.join(', ') };
}

/** Value: numbers, names and how-to words per content word, plus the prompt's topic. */
export function valuePart(facts: ClipFacts): PartResult {
  const { words } = facts;
  const content = words.filter((word) => isContentWord(word));
  const numbers = words.filter((word) => !word.filler && isNumberWord(word.text)).length;
  // Distinct names: saying "Wikipedia" five times is one concrete thing, not five.
  const names = new Set(words.filter((_, i) => isProperNoun(words, i)).map((w) => bareWord(w.text)))
    .size;
  const howTo = words.filter((w) => !w.filler && HOW_TO_WORDS.has(bareWord(w.text))).length;
  const density = (numbers + names + howTo) / Math.max(1, content.length);
  const densityPoints = clamp(20 + density * 200);
  const found = `${String(numbers)} numbers, ${String(names)} names, ${String(howTo)} how-to words in ${String(content.length)} content words`;
  const { topic } = facts;
  if (topic === undefined) return { points: densityPoints, reason: found };
  const points = clamp(0.6 * densityPoints + 40 * topic.coverage);
  const heard = topic.matched.length === 0 ? 'none' : topic.matched.join(', ');
  return { points, reason: `${found}; topic words heard: ${heard}` };
}

/** Trend: there is no honest local signal for it, so it is never scored. */
export function trendPart(): PartResult {
  return { points: undefined, reason: 'not scored: no local trend signal' };
}
