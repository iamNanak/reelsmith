import type { Analysis, EditPlan, PlanIssue, TimeRange, TranscriptWord } from '@reelsmith/schema';
import { misheardLine } from './hint-lines.js';
import { beatHints, misheardHints, type BeatHint } from './plan-hints.js';
import { bareWord, isGluePhrase, isGlueWord } from './word-kinds.js';

/**
 * Craft warnings: the plan is valid, but it reads like an amateur reel (glue words emphasised,
 * too few featured words, no music or camera on a long reel, misheard names left in). They
 * never block a render; each hint names the concrete words to use instead.
 */
export interface CraftFacts {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  /** The style has a `featured` slot (big words), so its density is worth checking. */
  readonly featuredSlot: boolean;
  /** The user's brand vocabulary: its words are spelled as the user wants, never misheard. */
  readonly brandTerms?: readonly string[];
}

const LONG_REEL_MS = 30_000;
const SECONDS_PER_CUE_MAX = 6;
const SECONDS_PER_CUE_MIN = 4;
const FEATURED_LIMIT = 12;
const SUGGESTIONS = 6;

interface FeaturedCue {
  readonly anchor?: { readonly startWord?: unknown; readonly endWord?: unknown };
  readonly text?: unknown;
}

export function craftIssues(facts: CraftFacts): PlanIssue[] {
  const { plan, analysis } = facts;
  const words = keptWords(
    analysis.transcript.words,
    plan.cuts.map((cut) => cut.range),
  );
  const keptMs = keptDurationMs(
    analysis.media.durationMs,
    plan.cuts.map((cut) => cut.range),
  );
  const beats = beatHints(words);
  return [
    ...emphasisIssues(plan, analysis.transcript.words, beats),
    ...(facts.featuredSlot
      ? featuredIssues({ plan, words: analysis.transcript.words, beats, keptMs })
      : []),
    ...longReelIssues(plan, keptMs),
    ...misheardIssues(plan, words, facts.brandTerms ?? []),
  ];
}

function keptWords(words: readonly TranscriptWord[], cuts: readonly TimeRange[]) {
  return words.filter(
    (word) => !cuts.some((c) => c.startMs <= word.range.startMs && word.range.endMs <= c.endMs),
  );
}

/** The reel's length: the clip minus its cuts, overlaps counted once. */
export function keptDurationMs(durationMs: number, cuts: readonly TimeRange[]): number {
  const sorted = [...cuts].sort((a, b) => a.startMs - b.startMs);
  let removed = 0;
  let reach = 0;
  for (const cut of sorted) {
    const start = Math.max(cut.startMs, reach);
    const end = Math.min(cut.endMs, durationMs);
    if (end > start) removed += end - start;
    reach = Math.max(reach, end);
  }
  return durationMs - removed;
}

function suggestions(beats: readonly BeatHint[], skip: ReadonlySet<number>): string {
  const picks = beats
    .map((beat) => beat.candidates.find((c) => !skip.has(c.i)))
    .filter((c) => c !== undefined)
    .slice(0, SUGGESTIONS);
  return picks.map((c) => `${String(c.i)}:${c.text}`).join(', ');
}

function emphasisIssues(
  plan: EditPlan,
  words: readonly TranscriptWord[],
  beats: readonly BeatHint[],
) {
  const { emphasis } = plan.captions;
  if (!plan.captions.enabled) return [];
  const glue = emphasis.filter((i) => isGlueWord(words[i]?.text ?? ''));
  const better = suggestions(beats, new Set(emphasis));
  if (glue.length > 0) {
    const list = glue.map((i) => `${String(i)}:${words[i]?.text ?? ''}`).join(', ');
    return [
      warn(
        { code: 'EMPHASIS_GLUE_WORD', path: 'captions.emphasis' },
        `Emphasis is on glue words (${list}); they carry no meaning, so the highlight reads as random.`,
        `Remove them and emphasise the hook word, numbers, names and the CTA keyword instead${better === '' ? '' : `, e.g. ${better}`}.`,
      ),
    ];
  }
  if (emphasis.length === 0 && words.length >= 20) {
    return [
      warn(
        { code: 'EMPHASIS_EMPTY', path: 'captions.emphasis' },
        'No caption emphasis: render picks one word per page by rule (a number, then a name, then a contrast word), which may miss the hook.',
        `Add the hook word, numbers, names and the CTA keyword to captions.emphasis${better === '' ? '' : `, e.g. ${better}`}.`,
      ),
    ];
  }
  return [];
}

function featuredCues(plan: EditPlan): FeaturedCue[] {
  const cues = plan.style.slots['featured'];
  return Array.isArray(cues) ? (cues as FeaturedCue[]) : [];
}

function cueText(cue: FeaturedCue, words: readonly TranscriptWord[]): string {
  if (typeof cue.text === 'string') return cue.text;
  const from = Number(cue.anchor?.startWord);
  const to = Number(cue.anchor?.endWord ?? from);
  return words
    .slice(from, to + 1)
    .map((word) => word.text)
    .join(' ');
}

interface FeaturedInput {
  readonly plan: EditPlan;
  readonly words: readonly TranscriptWord[];
  readonly beats: readonly BeatHint[];
  readonly keptMs: number;
}

function featuredIssues(input: FeaturedInput): PlanIssue[] {
  const cues = featuredCues(input.plan);
  const issues = cues.flatMap((cue, k) =>
    isGluePhrase(cueText(cue, input.words))
      ? [
          warn(
            { code: 'FEATURED_GLUE_WORD', path: `style.slots.featured[${String(k)}]` },
            `Featured word "${cueText(cue, input.words)}" is a glue word; a big word must carry the beat.`,
            'Feature a number, a name, the twist word or the CTA keyword; set text to what should show.',
          ),
        ]
      : [],
  );
  const sparse = sparseIssue(input, cues);
  return sparse === undefined ? issues : [...issues, sparse];
}

function sparseIssue(input: FeaturedInput, cues: readonly FeaturedCue[]): PlanIssue | undefined {
  const seconds = input.keptMs / 1000;
  const low = Math.min(FEATURED_LIMIT, Math.round(seconds / SECONDS_PER_CUE_MAX));
  if (cues.length >= low || low < 2) return undefined;
  const high = Math.min(FEATURED_LIMIT, Math.max(low, Math.round(seconds / SECONDS_PER_CUE_MIN)));
  const used = new Set(cues.flatMap((cue) => anchoredIndexes(cue)));
  const open = input.beats.filter((beat) => !rangeUsed(beat, used));
  const better = suggestions(open, used);
  return warn(
    { code: 'FEATURED_SPARSE', path: 'style.slots.featured' },
    `${String(cues.length)} featured word${cues.length === 1 ? '' : 's'} for a ${seconds.toFixed(0)} s reel; the guide wants one every 4–6 s (${String(low)}–${String(high)} here), on the hook, the numbers, the twist and the CTA.`,
    `Add one cue per beat${better === '' ? '' : `; beats with no cue yet: ${better}`} (analyze lists candidates per beat).`,
  );
}

function anchoredIndexes(cue: FeaturedCue): number[] {
  const from = Number(cue.anchor?.startWord);
  const to = Number(cue.anchor?.endWord ?? from);
  if (!Number.isInteger(from) || !Number.isInteger(to)) return [];
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, k) => from + k);
}

function rangeUsed(beat: BeatHint, used: ReadonlySet<number>): boolean {
  for (let i = beat.firstWord; i <= beat.lastWord; i++) if (used.has(i)) return true;
  return false;
}

function longReelIssues(plan: EditPlan, keptMs: number): PlanIssue[] {
  if (keptMs <= LONG_REEL_MS) return [];
  const seconds = (keptMs / 1000).toFixed(0);
  const issues: PlanIssue[] = [];
  if (plan.audio.music === undefined) {
    issues.push(
      warn(
        { code: 'MUSIC_MISSING', path: 'audio.music' },
        `No music on a ${seconds} s reel; long reels feel flat without a bed under the voice.`,
        'Add audio.music with a CC0 track from list_assets (duckDb 10–14, gainDb about -14, fadeOutMs 1500).',
      ),
    );
  }
  if ((plan.camera?.moves ?? []).length === 0) {
    issues.push(
      warn(
        { code: 'CAMERA_MISSING', path: 'camera.moves' },
        `No camera moves on a ${seconds} s reel; a static frame this long loses attention.`,
        'Add a punch-in (target face, scale 1.1) on the hook and one on the twist, plus at most one punch/hit accent on the biggest stressed word (three in all; more reads as a zoom on every cut).',
      ),
    );
  }
  return issues;
}

function misheardIssues(
  plan: EditPlan,
  words: readonly TranscriptWord[],
  brandTerms: readonly string[],
): PlanIssue[] {
  const spelled = [...plan.captions.replace.map((rule) => rule.from), ...brandTerms];
  const fixed = new Set(spelled.flatMap((text) => text.split(/\s+/u).map(bareWord)));
  const overridden = new Set(plan.captions.overrides.map((o) => o.word));
  const open = misheardHints(words).filter(
    (hint) =>
      !hint.words.some(
        (i) => overridden.has(i) || fixed.has(bareWord(words.find((w) => w.i === i)?.text ?? '')),
      ),
  );
  if (open.length === 0) return [];
  return [
    warn(
      { code: 'LIKELY_MISHEARD', path: 'captions.replace' },
      `Whisper was unsure of these words and they look like names: ${open.map(misheardLine).join('; ')}.`,
      'Check the real spelling (brand, product, place or person), then add captions.replace [{ from: "<as transcribed>", to: "<real name>" }]; leave them if they are right.',
    ),
  ];
}

function warn(at: { code: string; path: string }, message: string, hint: string): PlanIssue {
  return { severity: 'warning', ...at, message, hint };
}
