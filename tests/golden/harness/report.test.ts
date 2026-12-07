import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatReportMarkdown, overallStatus, writeReport, type ClipReport } from './report.js';

const passing: ClipReport = {
  clip: 'talking-head-01',
  checks: [
    { name: 'ssim', status: 'pass', detail: 'frames match', metrics: { meanSsim: 0.99 } },
    { name: 'loudness', status: 'skip', detail: 'the render has no audio', metrics: {} },
  ],
};
const failing: ClipReport = {
  clip: 'gate-01',
  checks: [{ name: 'av-sync', status: 'fail', detail: 'audio is 40 ms | late', metrics: {} }],
};

describe('golden report', () => {
  it('passes when nothing failed, even with skipped checks', () => {
    expect(overallStatus([passing])).toBe('pass');
    expect(overallStatus([passing, failing])).toBe('fail');
  });

  it('renders one table row per check and escapes pipes', () => {
    expect(formatReportMarkdown([passing, failing])).toBe(
      [
        '# Golden report: fail',
        '',
        '| Clip | Check | Status | Detail |',
        '| --- | --- | --- | --- |',
        '| talking-head-01 | ssim | pass | frames match |',
        '| talking-head-01 | loudness | skip | the render has no audio |',
        '| gate-01 | av-sync | fail | audio is 40 ms \\| late |',
        '',
      ].join('\n'),
    );
  });

  it('lists before/after stills under the table', () => {
    const withStills = { ...passing, stills: ['talking-head-01/compare/cue.jpg'] };

    expect(formatReportMarkdown([withStills])).toContain(
      '## Stills (expected | new)\n\n![talking-head-01 cue](talking-head-01/compare/cue.jpg)\n',
    );
  });

  it('writes report.json and report.md', () => {
    const dir = mkdtempSync(join(tmpdir(), 'golden-report-'));

    writeReport(dir, [passing]);

    const json = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8')) as unknown;
    expect(json).toEqual({ status: 'pass', clips: [passing] });
    expect(readFileSync(join(dir, 'report.md'), 'utf8')).toContain('# Golden report: pass');
  });
});
