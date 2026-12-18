import {
  buildTimeline,
  resolveAnchor,
  toOutputMs,
  type Analysis,
  type EditPlan,
  type PlanIssue,
  type Timeline,
  type WordAnchor,
} from '@reelsmith/schema';
import { beatHints } from './plan-hints.js';

/**
 * Pacing warnings (decision 0015): the opening must move by 2 s, nothing may sit still for long,
 * no kept piece may flash past, and the reel starts and ends on speech. "A change" is anything
 * the viewer sees change: a jump cut, a featured cue, a visual coming or going or one of its
 * actions landing, a camera move or accent, a look change or the hook card leaving. All times
 * are output times, after cuts.
 */
export interface PacingFacts {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
}

const HOOK_CHANGE_MS = 2000;
const STILL_MAX_MS = 5000;
const STILL_REPORTS = 3;
const FLASH_MS = 300;
const LEAD_MAX_MS = 600;
const TAIL_MAX_MS = 1500;
/** Room kept between a suggested cut and the word next to it (the 120–200 ms padding rule). */
const CUT_PAD_MS = 150;
/** The hook card's hold when the plan gives no `untilWord` (decision 0013). */
const HOOK_DEFAULT_MS = 3000;
const SUGGESTIONS = 4;

interface Candidate {
  readonly i: number;
  readonly text: string;
  readonly atMs: number;
}

export function pacingIssues(facts: PacingFacts): PlanIssue[] {
  const timeline = buildTimeline(facts.plan, facts.analysis);
  if (timeline.words.length === 0) return [];
  const changes = changeTimes(facts.plan, timeline);
  const candidates = candidateTimes(facts.analysis, timeline);
  return [
    ...hookIssues({ plan: facts.plan, changes, candidates }),
    ...stillIssues({ timeline, changes, candidates }),
    ...flashIssues(timeline),
    ...edgeIssues(facts.analysis, timeline),
  ];
}

const seconds = (ms: number): string => (ms / 1000).toFixed(1);

export function anchorOf(value: unknown): WordAnchor | undefined {
  const anchor = (value as { anchor?: { startWord?: unknown; endWord?: unknown } }).anchor;
  const startWord = Number(anchor?.startWord);
  const endWord = Number(anchor?.endWord ?? startWord);
  if (!Number.isInteger(startWord) || !Number.isInteger(endWord)) return undefined;
  return { startWord, endWord };
}

export function hookSlot(plan: EditPlan): { readonly untilWord?: unknown } | undefined {
  const hook = plan.style.slots['hook'];
  return typeof hook === 'object' && hook !== null ? hook : undefined;
}

/** When the hook card leaves, in output ms; undefined without a hook card. */
export function hookEndMs(plan: EditPlan, timeline: Timeline): number | undefined {
  const hook = hookSlot(plan);
  if (hook === undefined) return undefined;
  const until = Number(hook.untilWord);
  const word = timeline.words.find((w) => w.i === until);
  return word?.output.endMs ?? HOOK_DEFAULT_MS;
}

/** The words of a board's `data.actions` (Phase 2): each one visibly changes the board. */
function actionWords(data: unknown): number[] {
  const actions = (data as { actions?: unknown } | undefined)?.actions;
  if (!Array.isArray(actions)) return [];
  return actions.flatMap((action: unknown) => {
    const word = (action as { atWord?: unknown } | undefined)?.atWord;
    return typeof word === 'number' ? [word] : [];
  });
}

/**
 * A visual coming, going, and each of its actions landing. An action whose word was cut lands on
 * the next kept word inside the visual, as render fires it (viz `stepStartMs`).
 */
function visualTimes(plan: EditPlan, timeline: Timeline): number[] {
  return (plan.visuals ?? []).flatMap((visual) => {
    const range = resolveAnchor(timeline, visual.anchor);
    if (range === undefined) return [];
    const kept = timeline.words.filter(
      (w) => w.i >= visual.anchor.startWord && w.i <= visual.anchor.endWord,
    );
    const steps = actionWords(visual.data).flatMap((word) => {
      const at = kept.find((w) => w.i >= word);
      return at === undefined ? [] : [at.output.startMs];
    });
    return [range.startMs, range.endMs, ...steps];
  });
}

/** Every output moment where the picture visibly changes, sorted, once each. */
export function changeTimes(plan: EditPlan, timeline: Timeline): number[] {
  const featured = plan.style.slots['featured'];
  const anchored = [
    ...(Array.isArray(featured) ? featured : []).map(anchorOf),
    ...(plan.grade?.ranges ?? []).map((range) => range.anchor),
  ].flatMap((anchor) => {
    const range = anchor === undefined ? undefined : resolveAnchor(timeline, anchor);
    return range === undefined ? [] : [range.startMs];
  });
  const visuals = visualTimes(plan, timeline);
  const broll = (plan.broll ?? []).flatMap((item) => {
    const range = resolveAnchor(timeline, item.anchor);
    return range === undefined ? [] : [range.startMs, range.endMs];
  });
  const camera = (plan.camera?.moves ?? []).map((move) => toOutputMs(timeline, move.range.startMs));
  const times = [
    ...timeline.segments.slice(1).map((segment) => segment.outputStartMs),
    ...anchored,
    ...visuals,
    ...broll,
    ...camera,
    hookEndMs(plan, timeline),
  ].filter((t): t is number => t !== undefined && t >= 0 && t < timeline.durationMs);
  return [...new Set(times)].sort((a, b) => a - b);
}

/** Featured-word candidates (numbers, names, stressed words) at their output times. */
function candidateTimes(analysis: Analysis, timeline: Timeline): Candidate[] {
  const at = new Map(timeline.words.map((word) => [word.i, word.output.startMs]));
  const kept = analysis.transcript.words.filter((word) => at.has(word.i));
  return beatHints(kept).flatMap((beat) =>
    beat.candidates.map((c) => ({ i: c.i, text: c.text, atMs: at.get(c.i) ?? 0 })),
  );
}

function listBetween(candidates: readonly Candidate[], fromMs: number, toMs: number): string {
  return candidates
    .filter((c) => c.atMs >= fromMs && c.atMs < toMs)
    .sort((a, b) => a.atMs - b.atMs)
    .slice(0, SUGGESTIONS)
    .map((c) => `${String(c.i)}:${c.text}`)
    .join(', ');
}

interface HookInput {
  readonly plan: EditPlan;
  readonly changes: readonly number[];
  readonly candidates: readonly Candidate[];
}

/** HOOK_STILL's condition: no hook card and the first visible change is later than 2 s. */
export function hookStillFires(plan: EditPlan, changes: readonly number[]): boolean {
  const first = changes[0];
  return hookSlot(plan) === undefined && (first === undefined || first > HOOK_CHANGE_MS);
}

function hookIssues({ plan, changes, candidates }: HookInput): PlanIssue[] {
  const first = changes[0];
  if (!hookStillFires(plan, changes)) return [];
  const words = listBetween(candidates, 0, HOOK_CHANGE_MS);
  const message =
    first === undefined
      ? 'Nothing changes on screen in the whole reel (no cut, big word, visual or camera move), so the opening reads as a still frame.'
      : `The first visible change (a cut, big word, visual or camera move) lands at ${seconds(first)} s; the opening reads as a still frame and viewers scroll on.`;
  return [
    warn(
      { code: 'HOOK_STILL', path: 'style.slots.featured' },
      message,
      `Land a change by 2 s: a featured cue or a punch accent on a hook word${words === '' ? '' : ` (${words})`}, a hook card, or a cut of the warm-up before the hook.`,
    ),
  ];
}

interface StillInput {
  readonly timeline: Timeline;
  readonly changes: readonly number[];
  readonly candidates: readonly Candidate[];
}

/** Still stretches from the first change on; the opening belongs to HOOK_STILL. */
function stillIssues({ timeline, changes, candidates }: StillInput): PlanIssue[] {
  const edges = [...changes, timeline.durationMs];
  const stretches = edges
    .slice(0, -1)
    .map((from, k) => ({ from, to: edges[k + 1] ?? from }))
    .filter((s) => s.to - s.from > STILL_MAX_MS)
    .slice(0, STILL_REPORTS);
  return stretches.map(({ from, to }) => {
    const words = listBetween(candidates, from + 1000, to - 1000);
    return warn(
      { code: 'STATIC_STRETCH', path: 'style.slots.featured' },
      `Nothing changes on screen from ${seconds(from)}–${seconds(to)} s (${seconds(to - from)} s): no cut, big word, visual or camera move, so the frame goes still.`,
      `Change something every 2–3 s: a featured cue, an accent or a jump cut on a word in this stretch${words === '' ? '' : `, e.g. ${words}`}.`,
    );
  });
}

function flashIssues(timeline: Timeline): PlanIssue[] {
  if (timeline.segments.length < 2) return [];
  return timeline.segments.flatMap((segment) => {
    const ms = segment.sourceEndMs - segment.sourceStartMs;
    if (ms >= FLASH_MS) return [];
    const source = `${String(segment.sourceStartMs)}–${String(segment.sourceEndMs)} ms`;
    return [
      warn(
        { code: 'FLASH_PIECE', path: 'cuts' },
        `Only ${String(ms)} ms of footage is kept at ${seconds(segment.outputStartMs)} s between cuts; it shows as a flash, not a shot.`,
        `Join the cuts around it (source ${source}), or keep ${String(FLASH_MS)} ms or more there.`,
      ),
    ];
  });
}

function edgeIssues(analysis: Analysis, timeline: Timeline): PlanIssue[] {
  const first = timeline.words[0];
  const last = timeline.words.at(-1);
  if (first === undefined || last === undefined) return [];
  const issues: PlanIssue[] = [];
  if (first.output.startMs > LEAD_MAX_MS) {
    issues.push(
      warn(
        { code: 'LATE_FIRST_WORD', path: 'cuts' },
        `The first word is spoken at ${seconds(first.output.startMs)} s; the reel opens on silence before the hook.`,
        `Cut the opening silence: add_cut 0 to ${String(first.source.startMs - CUT_PAD_MS)} (reason dead-air).`,
      ),
    );
  }
  const tail = timeline.durationMs - last.output.endMs;
  if (tail > TAIL_MAX_MS) {
    issues.push(
      warn(
        { code: 'TRAILING_SILENCE', path: 'cuts' },
        `The reel runs ${seconds(tail)} s past the last word; it ends on dead air instead of the last line.`,
        `Cut the tail: add_cut ${String(last.source.endMs + CUT_PAD_MS)} to ${String(analysis.media.durationMs)} (reason dead-air), so the reel ends as the last line lands.`,
      ),
    );
  }
  return issues;
}

function warn(at: { code: string; path: string }, message: string, hint: string): PlanIssue {
  return { severity: 'warning', ...at, message, hint };
}
