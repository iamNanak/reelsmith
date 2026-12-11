import type { Analysis, Canvas, Cut, EditPlan, TimeRange, TranscriptWord } from '@reelsmith/schema';
import type { ClipRecord } from './clip-record.js';
import { beatHints, emphasisHints } from './plan-hints.js';
import { bareWord } from './word-kinds.js';

/** The longest hook card text a style allows (0013). */
export const MAX_TITLE_CHARS = 60;
/** Featured cue text is at most this long (mural's slot schema). */
const MAX_FEATURED_CHARS = 16;
const MAX_FEATURED = 12;

export interface ClipPlanRequest {
  readonly clip: ClipRecord;
  readonly analysis: Analysis;
  readonly styleId: string;
  readonly canvases: readonly Canvas[];
  readonly reframe?: 'face' | 'center';
  /** Shown as the hook card when the style has a hook slot. */
  readonly title?: string;
  /** The style has a `featured` slot: fill it with one strong word per beat. */
  readonly featured: boolean;
  /** Also take analyze's filler and dead-air cuts inside the clip. */
  readonly trimFillers: boolean;
}

/** Everything outside the clip is cut; inside it, analyze's suggested cuts when asked. */
export function clipCuts(
  clip: TimeRange,
  analysis: Pick<Analysis, 'media' | 'suggestedCuts'>,
  trimFillers: boolean,
): Cut[] {
  const durationMs = analysis.media.durationMs;
  const inside = trimFillers
    ? analysis.suggestedCuts.filter(
        (cut) => cut.range.startMs >= clip.startMs && cut.range.endMs <= clip.endMs,
      )
    : [];
  const cuts: Cut[] = [
    ...(clip.startMs > 0
      ? [{ id: 'clip-head', range: { startMs: 0, endMs: clip.startMs }, reason: 'manual' as const }]
      : []),
    ...inside,
    ...(clip.endMs < durationMs
      ? [
          {
            id: 'clip-tail',
            range: { startMs: clip.endMs, endMs: durationMs },
            reason: 'manual' as const,
          },
        ]
      : []),
  ];
  return cuts.sort((a, b) => a.range.startMs - b.range.startMs);
}

/** One featured word per 4–6 s beat: numbers, names, stressed words, never glue. */
export function featuredCues(words: readonly TranscriptWord[]): Record<string, unknown>[] {
  return beatHints(words)
    .map((beat) => beat.candidates.find((c) => c.text.length <= MAX_FEATURED_CHARS))
    .filter((c) => c !== undefined)
    .slice(0, MAX_FEATURED)
    .map((c) => ({ id: `f-${String(c.i)}`, anchor: { startWord: c.i, endWord: c.i } }));
}

/** A hook card holds about this long (the presets' default), hiding featured cues under it. */
const HOOK_HOLD_MS = 3_500;

function slotsFor(req: ClipPlanRequest, words: readonly TranscriptWord[]): Record<string, unknown> {
  const hookEnd = req.clip.startMs + HOOK_HOLD_MS;
  const after = req.title === undefined ? words : words.filter((w) => w.range.startMs >= hookEnd);
  const featured = req.featured ? featuredCues(after) : [];
  return {
    ...(featured.length > 0 ? { featured } : {}),
    ...(req.title === undefined ? {} : { hook: { text: req.title } }),
  };
}

/**
 * A normal edit plan for one clip: the source is the whole analysed clip, everything outside
 * the clip is cut, so render, Studio, revise and auto-motion work on it unchanged.
 */
export function clipPlan(req: ClipPlanRequest): Record<string, unknown> {
  const { clip, analysis } = req;
  const words = analysis.transcript.words.slice(clip.startWord, clip.endWord + 1);
  return {
    version: 1,
    source: { kind: 'clip', path: analysis.media.path, analysisId: analysis.id },
    canvases: [...req.canvases],
    cuts: clipCuts(clip, analysis, req.trimFillers),
    captions: {
      enabled: true,
      emphasis: emphasisHints(words, beatHints(words)),
      overrides: [],
    },
    style: { id: req.styleId, slots: slotsFor(req, words) },
    audio: {},
    ...(req.reframe === undefined ? {} : { reframe: req.reframe }),
  };
}

/** A clip title that fits the hook card, or why not. */
export function checkTitle(title: string): string | undefined {
  const trimmed = title.trim();
  if (trimmed === '') return 'The title is empty.';
  return trimmed.length > MAX_TITLE_CHARS
    ? `The title has ${String(trimmed.length)} characters; a hook card holds ${String(MAX_TITLE_CHARS)}.`
    : undefined;
}

/** Words whose bare text is the same, for checking a title is not the first sentence. */
export function sameWords(a: string, b: string): boolean {
  const norm = (text: string) =>
    text
      .split(/\s+/u)
      .map(bareWord)
      .filter((w) => w !== '')
      .join(' ');
  return norm(a) === norm(b);
}

/** Never start or end the cover window inside a word: the cut would split it. */
function outsideWords(
  words: readonly TranscriptWord[],
  atMs: number,
  side: 'start' | 'end',
): number {
  const inside = words.find((w) => w.range.startMs < atMs && w.range.endMs > atMs);
  if (inside === undefined) return atMs;
  return side === 'start' ? inside.range.startMs : inside.range.endMs;
}

export interface CoverWindow {
  readonly startMs: number;
  readonly endMs: number;
  /** When in the cover render the keyframe shows. */
  readonly grabMs: number;
}

/** About 4 s around the keyframe, so the hook card is fully on when the keyframe shows. */
export function coverWindow(analysis: Analysis, keyframeMs: number): CoverWindow {
  const { words } = analysis.transcript;
  const duration = analysis.media.durationMs;
  const startMs = outsideWords(words, Math.max(0, keyframeMs - 1500), 'start');
  const endMs = outsideWords(words, Math.min(duration, startMs + 4000), 'end');
  return { startMs, endMs, grabMs: Math.max(0, Math.min(keyframeMs, endMs) - startMs) };
}

function coverSlots(
  slots: Readonly<Record<string, unknown>>,
  keptWords: readonly TranscriptWord[],
): Record<string, unknown> {
  const { featured, hook, ...rest } = slots;
  const kept = new Set(keptWords.map((w) => w.i));
  const cues = Array.isArray(featured)
    ? (featured as { anchor: { startWord: number } }[]).filter((f) => kept.has(f.anchor.startWord))
    : undefined;
  const text = (hook as { text?: unknown } | undefined)?.text;
  return {
    ...rest,
    ...(cues === undefined ? {} : { featured: cues.length > 0 ? cues : featuredCues(keptWords) }),
    ...(typeof text === 'string' ? { hook: { text, captions: 'hide' } } : {}),
  };
}

/**
 * The cover's plan: the clip plan cut down to the cover window, no captions, music, visuals
 * or camera moves; the title stays as the hook card and featured cues only inside the window.
 */
export function coverPlan(plan: EditPlan, window: CoverWindow, analysis: Analysis): EditPlan {
  const base: EditPlan = { ...plan };
  delete base.camera;
  delete base.visuals;
  const keptWords = analysis.transcript.words.filter(
    (w) => w.range.startMs >= window.startMs && w.range.endMs <= window.endMs,
  );
  return {
    ...base,
    cuts: clipCuts(window, analysis, false).map((cut) => ({
      ...cut,
      id: cut.id.replace('clip', 'cover'),
    })),
    captions: { ...plan.captions, enabled: false },
    style: { ...plan.style, slots: coverSlots(plan.style.slots, keptWords) },
    audio: {},
  };
}
