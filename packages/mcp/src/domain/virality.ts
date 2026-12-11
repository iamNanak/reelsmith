import {
  flowPart,
  hookPart,
  trendPart,
  valuePart,
  type ClipFacts,
  type PartResult,
} from './virality-parts.js';
import { energyPart } from './virality-energy.js';
import { visualPart } from './virality-visual.js';

export type { ClipFacts } from './virality-parts.js';

export const GRADE_PARTS = ['hook', 'flow', 'value', 'energy', 'visual', 'trend'] as const;
export type GradePart = (typeof GRADE_PARTS)[number];

/** How much each part counts toward the score; parts that are not scored drop out. */
export type ViralityWeights = Readonly<Record<GradePart, number>>;

export const DEFAULT_WEIGHTS: ViralityWeights = {
  hook: 0.3,
  flow: 0.2,
  value: 0.2,
  energy: 0.2,
  visual: 0.1,
  trend: 0,
};

/**
 * A clip is only as shareable as its weakest part: a scored part below `below` pulls the score
 * down by `pull` points per point short, so one clear weakness is not averaged away.
 */
export const WEAKEST_PART = { below: 55, pull: 0.5 } as const;

export interface PartGrade {
  /** 0–100, or undefined when the part is not scored. */
  readonly points: number | undefined;
  /** A, A-, B+ … F, or "—" when not scored. */
  readonly grade: string;
  readonly reason: string;
}

export interface ViralityScore {
  /** 0–100: the weighted mean of the scored parts, less the weakest part's pull. */
  readonly score: number;
  readonly grades: Readonly<Record<GradePart, PartGrade>>;
  /** Why the score is below the weighted mean, when the weakest part pulled it down. */
  readonly note?: string;
}

const LETTERS: readonly (readonly [number, string])[] = [
  [90, 'A'],
  [85, 'A-'],
  [80, 'B+'],
  [75, 'B'],
  [70, 'B-'],
  [65, 'C+'],
  [60, 'C'],
  [55, 'C-'],
  [50, 'D'],
];

export function letterGrade(points: number | undefined): string {
  if (points === undefined) return '—';
  return LETTERS.find(([floor]) => points >= floor)?.[1] ?? 'F';
}

function graded(part: PartResult): PartGrade {
  return { points: part.points, grade: letterGrade(part.points), reason: part.reason };
}

const label = (part: GradePart): string => part.charAt(0).toUpperCase() + part.slice(1);

/** The weakest scored part that counts, and how far it pulls the score down. */
function weakestPull(
  grades: Readonly<Record<GradePart, PartGrade>>,
  weights: ViralityWeights,
): { points: number; note: string } | undefined {
  const counted = GRADE_PARTS.filter((p) => weights[p] > 0 && grades[p].points !== undefined);
  const weakest = counted.sort((a, b) => (grades[a].points ?? 0) - (grades[b].points ?? 0))[0];
  const points = weakest === undefined ? undefined : grades[weakest].points;
  if (weakest === undefined || points === undefined || points >= WEAKEST_PART.below) return;
  const pull = Math.round((WEAKEST_PART.below - points) * WEAKEST_PART.pull);
  const grade = grades[weakest].grade;
  return {
    points: pull,
    note: `weak ${label(weakest)} (${grade}) pulls the score down ${String(pull)}`,
  };
}

/**
 * The clip's virality score: deterministic and explainable. Every part says why in one line;
 * a part with no data (Trend always; Energy, Visual without loudness, shots or faces) shows
 * "—" and its weight drops out: UNKNOWN is never scored as good.
 */
export function scoreClip(
  facts: ClipFacts,
  weights: ViralityWeights = DEFAULT_WEIGHTS,
): ViralityScore {
  const grades: Record<GradePart, PartGrade> = {
    hook: graded(hookPart(facts)),
    flow: graded(flowPart(facts)),
    value: graded(valuePart(facts)),
    energy: graded(energyPart(facts)),
    visual: graded(visualPart(facts)),
    trend: graded(trendPart()),
  };
  let total = 0;
  let weight = 0;
  for (const part of GRADE_PARTS) {
    const points = grades[part].points;
    if (points === undefined || weights[part] <= 0) continue;
    total += points * weights[part];
    weight += weights[part];
  }
  const mean = weight === 0 ? 0 : total / weight;
  const pull = weakestPull(grades, weights);
  const score = Math.max(0, Math.round(mean - (pull?.points ?? 0)));
  return pull === undefined ? { score, grades } : { score, grades, note: pull.note };
}
