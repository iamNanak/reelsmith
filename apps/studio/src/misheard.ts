// Words whisper was unsure of that look like names, read from plan_edit's LIKELY_MISHEARD
// warning ("12–13 "San Xing" (confidence 0.41; also said at 40)").
import type { PlanIssue } from '@reelsmith/schema';

export interface Misheard {
  readonly startWord: number;
  readonly endWord: number;
  readonly text: string;
}

export function misheardOf(issues: readonly PlanIssue[]): Misheard[] {
  const issue = issues.find((i) => i.code === 'LIKELY_MISHEARD');
  if (issue === undefined) return [];
  return [...issue.message.matchAll(/(\d+)(?:–(\d+))? "([^"]+)"/gu)].map((m) => ({
    startWord: Number(m[1]),
    endWord: Number(m[2] ?? m[1]),
    text: m[3] ?? '',
  }));
}

/** Every word index the warning names, for marking them on the timeline. */
export function misheardWords(issues: readonly PlanIssue[]): Set<number> {
  const out = new Set<number>();
  for (const m of misheardOf(issues)) for (let i = m.startWord; i <= m.endWord; i += 1) out.add(i);
  return out;
}
