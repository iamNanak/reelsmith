import {
  flowPart,
  hookPart,
  trendPart,
  valuePart,
  type ClipFacts,
  type PartResult,
} from './virality-parts.js';

export type { ClipFacts } from './virality-parts.js';

export const GRADE_PARTS = ['hook', 'flow', 'value', 'trend'] as const;
export type GradePart = (typeof GRADE_PARTS)[number];

/** How much each part counts toward the score; parts that are not scored drop out. */
export type ViralityWeights = Readonly<Record<GradePart, number>>;

export const DEFAULT_WEIGHTS: ViralityWeights = { hook: 0.4, flow: 0.3, value: 0.3, trend: 0 };

export interface PartGrade {
  /** 0–100, or undefined when the part is not scored. */
  readonly points: number | undefined;
  /** A, A-, B+ … F, or "—" when not scored. */
  readonly grade: string;
  readonly reason: string;
}

export interface ViralityScore {
  /** 0–100: the weighted mean of the scored parts. */
  readonly score: number;
  readonly grades: Readonly<Record<GradePart, PartGrade>>;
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

/**
 * The clip's virality score: deterministic and explainable. Every part says why in one line;
 * Trend is never scored (no honest local signal), so it shows "—" and its weight drops out.
 */
export function scoreClip(
  facts: ClipFacts,
  weights: ViralityWeights = DEFAULT_WEIGHTS,
): ViralityScore {
  const grades: Record<GradePart, PartGrade> = {
    hook: graded(hookPart(facts)),
    flow: graded(flowPart(facts)),
    value: graded(valuePart(facts)),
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
  return { score: weight === 0 ? 0 : Math.round(total / weight), grades };
}
