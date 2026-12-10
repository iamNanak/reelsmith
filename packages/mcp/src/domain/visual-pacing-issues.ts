import {
  buildTimeline,
  resolveAnchor,
  type Analysis,
  type EditPlan,
  type PlanIssue,
  type Visual,
} from '@reelsmith/schema';

/**
 * Visual variety and reading time (decision 0015): the same kind of visual twice in a row reads
 * as a repeat, the same visual twice reads as a mistake, and a visual needs about 0.6 s on
 * screen to be read. Split visuals have their own minimum (SPLIT_TOO_SHORT).
 */
const READ_MS = 600;

interface Placed {
  readonly visual: Visual;
  readonly index: number;
}

export function visualPacingIssues(plan: EditPlan, analysis: Analysis): PlanIssue[] {
  const visuals = plan.visuals ?? [];
  if (visuals.length === 0) return [];
  const ordered = visuals
    .map((visual, index) => ({ visual, index }))
    .sort((a, b) => a.visual.anchor.startWord - b.visual.anchor.startWord);
  return [...repeatIssues(ordered), ...shortIssues(plan, analysis)];
}

/** Data with keys sorted, so key order never hides a duplicate. */
function fingerprint(visual: Visual): string {
  const sortKeys = (_: string, value: unknown): unknown =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
      : value;
  return `${visual.template} ${JSON.stringify(visual.data, sortKeys)}`;
}

function repeatIssues(ordered: readonly Placed[]): PlanIssue[] {
  const seen = new Map<string, string>();
  return ordered.flatMap((item, k) => {
    const at = `visuals[${String(item.index)}]`;
    const key = fingerprint(item.visual);
    const twin = seen.get(key);
    seen.set(key, item.visual.id);
    if (twin !== undefined) {
      return [
        warn(
          { code: 'VISUAL_DUPLICATE', path: at },
          `Visuals "${twin}" and "${item.visual.id}" show the same ${item.visual.template} with the same data; a repeat reads as a mistake.`,
          'Remove one, or show something new the second time (another number, another template).',
        ),
      ];
    }
    const before = ordered[k - 1]?.visual;
    if (before?.template !== item.visual.template) return [];
    return [
      warn(
        { code: 'VISUAL_REPEAT', path: at },
        `Visuals "${before.id}" and "${item.visual.id}" are both ${item.visual.template}, one after the other; the second feels like a repeat.`,
        'Use another template for one of them, or put a featured word or the speaker between them.',
      ),
    ];
  });
}

function shortIssues(plan: EditPlan, analysis: Analysis): PlanIssue[] {
  const timeline = buildTimeline(plan, analysis);
  return (plan.visuals ?? []).flatMap((visual, i) => {
    if (visual.layout === 'split') return [];
    const range = resolveAnchor(timeline, visual.anchor);
    if (range === undefined) return [];
    const ms = range.endMs - range.startMs;
    if (ms >= READ_MS) return [];
    return [
      warn(
        { code: 'VISUAL_TOO_SHORT', path: `visuals[${String(i)}].anchor` },
        `Visual "${visual.id}" is on screen for ${String(ms)} ms; under ${String(READ_MS)} ms it is gone before it can be read.`,
        `Anchor it to more words (a later endWord) so it stays ${String(READ_MS)} ms or more.`,
      ),
    ];
  });
}

function warn(at: { code: string; path: string }, message: string, hint: string): PlanIssue {
  return { severity: 'warning', ...at, message, hint };
}
