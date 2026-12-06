// Golden report: report.json for tools and report.md for the PR description.
// Stub for task 7: the table only; before/after stills come with the runner.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CheckResult } from './checks/check-result.js';

export interface ClipReport {
  readonly clip: string;
  readonly checks: readonly CheckResult[];
}

/** Fails when any check failed; skipped checks do not fail the run. */
export function overallStatus(clips: readonly ClipReport[]): 'pass' | 'fail' {
  const failed = clips.some((clip) => clip.checks.some((check) => check.status === 'fail'));
  return failed ? 'fail' : 'pass';
}

function cell(text: string): string {
  return text.replaceAll('|', '\\|').replaceAll('\n', ' ');
}

export function formatReportMarkdown(clips: readonly ClipReport[]): string {
  const rows = clips.flatMap((clip) =>
    clip.checks.map(
      (check) => `| ${clip.clip} | ${check.name} | ${check.status} | ${cell(check.detail)} |`,
    ),
  );
  return [
    `# Golden report: ${overallStatus(clips)}`,
    '',
    '| Clip | Check | Status | Detail |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

export function writeReport(outDir: string, clips: readonly ClipReport[]): void {
  mkdirSync(outDir, { recursive: true });
  const json = { status: overallStatus(clips), clips };
  writeFileSync(join(outDir, 'report.json'), `${JSON.stringify(json, null, 2)}\n`);
  writeFileSync(join(outDir, 'report.md'), formatReportMarkdown(clips));
}
