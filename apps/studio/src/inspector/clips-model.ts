// The shapes find_clips sends back and the graded parts shown for each clip (pure).

export interface PartGrade {
  readonly points?: number;
  readonly grade: string;
  readonly reason: string;
}

export interface FoundClip {
  readonly id: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly text: string;
  readonly title?: string;
  /** 0–100. */
  readonly score: number;
  /** Why the score sits below the parts' mean, when the weakest part pulled it down. */
  readonly scoreNote?: string;
  readonly grades: Readonly<Record<string, PartGrade>>;
}

/** The parts the list shows, in this order; Trend has no honest local signal, so it is left out. */
const PARTS = [
  ['hook', 'Hook'],
  ['flow', 'Flow'],
  ['value', 'Value'],
  ['energy', 'Energy'],
  ['visual', 'Visual'],
] as const;

export function gradeRows(clip: FoundClip): { part: string; grade: string; reason: string }[] {
  return PARTS.map(([key, part]) => {
    const g = clip.grades[key];
    return { part, grade: g?.grade ?? '—', reason: g?.reason ?? 'Not scored' };
  });
}
