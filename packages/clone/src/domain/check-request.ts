/**
 * Checks a learnStyle request before any file is read: the profile id and name, how many reels,
 * duplicates, and links. Clone only reads local files the user already has; it never downloads
 * (platform terms, see docs/brief.md). Pure.
 */
import { formatPath, StyleProfileSchema, type PlanIssue } from '@reelsmith/schema';

export interface CloneRequestShape {
  readonly files: readonly string[];
  readonly name: string;
  readonly id: string;
}

export interface ReelFile {
  /** Position in the request's `files`, for issue paths. */
  readonly index: number;
  readonly path: string;
}

export interface CheckedRequest {
  readonly reels: readonly ReelFile[];
  readonly issues: readonly PlanIssue[];
}

const MIN_REELS = 3;
const MAX_REELS = 5;
/** The most reels a StyleProfile can record. */
const HARD_MAX_REELS = 10;

const URL_PATTERN = /^[a-z][a-z0-9+.-]*:\/\//i;

function identityIssues(request: CloneRequestShape): PlanIssue[] {
  const parsed = StyleProfileSchema.pick({ id: true, name: true }).safeParse({
    id: request.id,
    name: request.name,
  });
  if (parsed.success) return [];
  return parsed.error.issues.map((issue) => ({
    severity: 'error',
    code: 'INVALID_PROFILE',
    path: formatPath(issue.path),
    message: issue.message,
  }));
}

function countIssues(count: number): PlanIssue[] {
  if (count === 0) {
    const message = 'Give 3–5 local video files of the creator’s reels.';
    return [{ severity: 'error', code: 'NO_FILES', path: 'files', message }];
  }
  if (count > HARD_MAX_REELS) {
    const message = `At most ${String(HARD_MAX_REELS)} reels; ${String(count)} were given.`;
    return [{ severity: 'error', code: 'TOO_MANY_FILES', path: 'files', message }];
  }
  if (count > MAX_REELS) {
    const message = `${String(count)} reels were given; 3–5 is enough and faster.`;
    return [{ severity: 'warning', code: 'MANY_REELS', path: 'files', message }];
  }
  return [];
}

function fileIssue(code: string, index: number, message: string): PlanIssue {
  return { severity: 'warning', code, path: `files[${String(index)}]`, message };
}

function pickFiles(files: readonly string[]): CheckedRequest {
  const seen = new Set<string>();
  const reels: ReelFile[] = [];
  const issues: PlanIssue[] = [];
  files.forEach((path, index) => {
    if (URL_PATTERN.test(path)) {
      const message = `${path} is a link. Clone reads only local files you already have; it never downloads.`;
      issues.push(fileIssue('URL_NOT_SUPPORTED', index, message));
    } else if (seen.has(path)) {
      issues.push(fileIssue('DUPLICATE_FILE', index, `${path} is listed twice; it counts once.`));
    } else {
      seen.add(path);
      reels.push({ index, path });
    }
  });
  return { reels, issues };
}

/** The files to measure, and every problem with the request. Errors mean: do not start. */
export function checkRequest(request: CloneRequestShape): CheckedRequest {
  const picked = pickFiles(request.files);
  const issues = [
    ...identityIssues(request),
    ...countIssues(request.files.length),
    ...picked.issues,
  ];
  return { reels: picked.reels, issues };
}

/** Warning added after measuring, when fewer than MIN_REELS reels could be used. */
export function fewReelsIssue(usable: number): PlanIssue | undefined {
  if (usable === 0 || usable >= MIN_REELS) return undefined;
  const message = `Only ${String(usable)} reel(s) could be measured; 3–5 give a steadier profile.`;
  return { severity: 'warning', code: 'FEW_REELS', path: 'files', message };
}
