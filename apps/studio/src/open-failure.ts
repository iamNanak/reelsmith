// Why a clip didn't open, in plain words for the card, with the engine's text kept as details.
import type { PlanIssue } from '@reelsmith/schema';

export interface OpenFailure {
  readonly title: string;
  readonly reason: string;
  readonly details: readonly string[];
}

interface FailedAnswer {
  readonly text?: string;
  readonly issues?: readonly PlanIssue[];
}

const TITLE = "Couldn't open this clip";
const STYLE = /^Style "([^"]+)"/;

/** Carries the failure from openClip's steps to its catch. */
export class OpenFailedError extends Error {
  constructor(readonly failure: OpenFailure) {
    super(failure.reason);
  }
}

function reasonFor(issue: PlanIssue): string {
  const style = STYLE.exec(issue.message)?.[1];
  if (style !== undefined)
    return `The "${style}" caption style has a setting this build can't read. Rebuild Reelsmith, restart the Studio and try again.`;
  return issue.message;
}

const detail = (issue: PlanIssue): string =>
  [`${issue.code}${issue.path === '' ? '' : ` at ${issue.path}`}: ${issue.message}`, issue.hint]
    .filter(Boolean)
    .join(' ');

/** Only errors stop an open; warnings wait for the Problems panel once a plan is open. */
export function failureFromAnswer(answer: FailedAnswer, fallback: string): OpenFailure {
  const errors = (answer.issues ?? []).filter((i) => i.severity === 'error');
  const first = errors[0];
  if (first === undefined) return { title: TITLE, reason: fallback, details: [] };
  return { title: TITLE, reason: reasonFor(first), details: errors.map(detail) };
}

export function failureFromError(error: unknown): OpenFailure {
  if (error instanceof OpenFailedError) return error.failure;
  const text = error instanceof Error ? error.message : String(error);
  return { title: TITLE, reason: text === '' ? 'Something stopped the open.' : text, details: [] };
}
