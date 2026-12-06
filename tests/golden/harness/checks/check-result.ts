// The common shape every golden check returns, so the runner and report treat them alike.

type CheckStatus = 'pass' | 'fail' | 'skip';

export interface CheckResult {
  /** Stable check name, e.g. "ssim", "caption-timing". */
  readonly name: string;
  readonly status: CheckStatus;
  /** One plain-English sentence a person can act on. */
  readonly detail: string;
  /** Numbers for the report table, e.g. { meanSsim: 0.991 }. */
  readonly metrics: Readonly<Record<string, number>>;
}

interface Verdict {
  readonly pass: boolean;
  readonly detail: string;
  readonly metrics?: Readonly<Record<string, number>>;
}

export function verdict(name: string, outcome: Verdict): CheckResult {
  return {
    name,
    status: outcome.pass ? 'pass' : 'fail',
    detail: outcome.detail,
    metrics: outcome.metrics ?? {},
  };
}

export function skipped(name: string, detail: string): CheckResult {
  return { name, status: 'skip', detail, metrics: {} };
}

/** Rounds for messages and metrics; keeps reports stable and readable. */
export function round(value: number, digits = 3): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}
