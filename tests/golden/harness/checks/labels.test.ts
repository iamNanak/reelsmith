import { describe, expect, it } from 'vitest';
import { parseAudacityLabels } from './labels.js';

describe('parseAudacityLabels', () => {
  it('reads start, end and word from tab-separated seconds', () => {
    const text = '0.400000\t0.750000\tNobody\n0.800000\t1.050000\ttells\n';

    expect(parseAudacityLabels(text)).toEqual({
      ok: true,
      value: [
        { startMs: 400, endMs: 750, text: 'Nobody' },
        { startMs: 800, endMs: 1050, text: 'tells' },
      ],
    });
  });

  it('skips blank lines, Windows line ends and spectral selection lines', () => {
    const text = '1.0\t1.2\tनमस्ते\r\n\\\t200.0\t3000.0\r\n\r\n';

    expect(parseAudacityLabels(text)).toEqual({
      ok: true,
      value: [{ startMs: 1000, endMs: 1200, text: 'नमस्ते' }],
    });
  });

  it('names the line when a time is not a number', () => {
    expect(parseAudacityLabels('0.4\t0.7\thi\n0,8\t1,0\tthere\n')).toEqual({
      ok: false,
      error:
        'labels.txt line 2: expected "start<TAB>end<TAB>word" in seconds, got "0,8\t1,0\tthere"',
    });
  });

  it('rejects a label without a word', () => {
    const parsed = parseAudacityLabels('0.4\t0.7\t\n');

    expect(parsed.ok ? '' : parsed.error).toBe('labels.txt line 1: the label has no word');
  });

  it('rejects an end before the start', () => {
    const parsed = parseAudacityLabels('0.9\t0.7\thi\n');

    expect(parsed.ok ? '' : parsed.error).toContain('before start');
  });

  it('rejects an empty file', () => {
    expect(parseAudacityLabels('\n')).toEqual({ ok: false, error: 'labels.txt has no labels' });
  });
});
