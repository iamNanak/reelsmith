import { describe, expect, it } from 'vitest';
import { checkLoudness, ebur128Args, parseEbur128Summary } from './loudness.js';

function summaryText(integrated: string, peak: string): string {
  return [
    '[Parsed_ebur128_0 @ 0x600] t: 2.9 TARGET:-23 LUFS M: -14.0 S: -14.1 I: -14.3 LUFS LRA: 0.5 LU',
    '[Parsed_ebur128_0 @ 0x600] Summary:',
    '',
    '  Integrated loudness:',
    `    I:         ${integrated} LUFS`,
    '    Threshold: -24.5 LUFS',
    '',
    '  Loudness range:',
    '    LRA:         5.3 LU',
    '',
    '  True peak:',
    `    Peak:       ${peak} dBFS`,
  ].join('\n');
}

describe('parseEbur128Summary', () => {
  it('reads integrated loudness and true peak from the Summary block, not the live lines', () => {
    expect(parseEbur128Summary(summaryText('-14.2', '-1.3'))).toEqual({
      ok: true,
      value: { integratedLufs: -14.2, truePeakDbtp: -1.3 },
    });
  });

  it('reads -inf for digital silence', () => {
    const parsed = parseEbur128Summary(summaryText('-70.0', '-inf'));

    expect(parsed.ok && parsed.value.truePeakDbtp).toBe(-Infinity);
  });

  it('fails without a Summary block', () => {
    expect(parseEbur128Summary('Error').ok).toBe(false);
  });

  it('fails when true peak was not measured', () => {
    const parsed = parseEbur128Summary('Summary:\n  I: -14.0 LUFS\n');

    expect(parsed.ok ? '' : parsed.error).toContain('peak=true');
  });
});

describe('checkLoudness', () => {
  it('passes at -14 LUFS and -1 dBTP exactly, and within ±1 LU', () => {
    expect(checkLoudness({ integratedLufs: -14, truePeakDbtp: -1 }).status).toBe('pass');
    expect(checkLoudness({ integratedLufs: -13, truePeakDbtp: -2 }).status).toBe('pass');
    expect(checkLoudness({ integratedLufs: -15, truePeakDbtp: -2 }).status).toBe('pass');
  });

  it('fails when too quiet or too loud', () => {
    expect(checkLoudness({ integratedLufs: -15.1, truePeakDbtp: -2 }).detail).toContain(
      'outside -14 ±1',
    );
    expect(checkLoudness({ integratedLufs: -12.9, truePeakDbtp: -2 }).status).toBe('fail');
  });

  it('fails when the true peak is above -1 dBTP', () => {
    const result = checkLoudness({ integratedLufs: -14, truePeakDbtp: -0.5 });

    expect(result.status).toBe('fail');
    expect(result.detail).toContain('true peak -0.5 dBTP');
  });

  it('skips a render without audio', () => {
    expect(checkLoudness(undefined).status).toBe('skip');
  });
});

describe('ebur128Args', () => {
  it('measures the first audio stream with true peak on', () => {
    expect(ebur128Args('/r.mp4')).toEqual(expect.arrayContaining(['-af', 'ebur128=peak=true']));
  });
});
