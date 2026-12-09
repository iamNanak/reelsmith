import { describe, expect, it } from 'vitest';
import { formatSrt, formatVtt, srtTime, vttTime } from './subtitle-format.js';

const cues = [
  { startMs: 1500, endMs: 2750, lines: ['Hello there', 'my friend'] },
  { startMs: 3000, endMs: 4000, lines: ['Bye.'] },
];

describe('srtTime / vttTime', () => {
  it('pads zero, sub-minute and rolls over at 59.999 s', () => {
    expect(srtTime(0)).toBe('00:00:00,000');
    expect(srtTime(59_999)).toBe('00:00:59,999');
    expect(srtTime(60_000)).toBe('00:01:00,000');
    expect(vttTime(59_999)).toBe('00:00:59.999');
  });

  it('writes hours for clips of an hour or more', () => {
    expect(srtTime(3_600_000)).toBe('01:00:00,000');
    expect(srtTime(3_723_456)).toBe('01:02:03,456');
    expect(vttTime(3_723_456)).toBe('01:02:03.456');
    expect(srtTime(100 * 3_600_000)).toBe('100:00:00,000');
  });
});

describe('formatSrt', () => {
  it('numbers cues from 1, uses CRLF and no BOM', () => {
    const text = formatSrt(cues);
    expect(text).toBe(
      '1\r\n00:00:01,500 --> 00:00:02,750\r\nHello there\r\nmy friend\r\n\r\n' +
        '2\r\n00:00:03,000 --> 00:00:04,000\r\nBye.\r\n\r\n',
    );
    expect(text.charCodeAt(0)).not.toBe(0xfeff);
  });

  it('replaces --> in text so the timing line stays valid', () => {
    const text = formatSrt([{ startMs: 0, endMs: 500, lines: ['a --> b & <c>'] }]);
    expect(text).toContain('a → b & <c>');
  });

  it('round-trips Devanagari and emoji as UTF-8 bytes', () => {
    const line = 'क्षमा करें 👋🏽';
    const text = formatSrt([{ startMs: 0, endMs: 500, lines: [line] }]);
    expect(Buffer.from(text, 'utf8').toString('utf8')).toBe(text);
    expect(text).toContain(line);
    expect(Buffer.from(text, 'utf8')[0]).toBe('1'.charCodeAt(0));
  });

  it('gives an empty string for no cues', () => {
    expect(formatSrt([])).toBe('');
  });
});

describe('formatVtt', () => {
  it('starts with WEBVTT, uses dots, LF, ordered non-overlapping cues', () => {
    const text = formatVtt(cues);
    expect(text).toBe(
      'WEBVTT\n\n00:00:01.500 --> 00:00:02.750\nHello there\nmy friend\n\n' +
        '00:00:03.000 --> 00:00:04.000\nBye.\n\n',
    );
    expect(text).not.toContain('\r');
    const times = [...text.matchAll(/(\d\d:\d\d:\d\d\.\d{3}) --> (\d\d:\d\d:\d\d\.\d{3})/g)];
    expect(times).toHaveLength(2);
    const pairs = times.map((m) => ({ start: m[1] ?? '', end: m[2] ?? '' }));
    for (const [index, pair] of pairs.entries()) {
      expect(pair.start < pair.end).toBe(true);
      const next = pairs[index + 1];
      if (next !== undefined) expect(pair.end <= next.start).toBe(true);
    }
  });

  it('escapes & < > after replacing -->', () => {
    const text = formatVtt([{ startMs: 0, endMs: 500, lines: ['a --> b & <i>c</i>'] }]);
    expect(text).toContain('a → b &amp; &lt;i&gt;c&lt;/i&gt;');
    expect(text).not.toContain('&amp;gt');
  });

  it('is just the header for no cues', () => {
    expect(formatVtt([])).toBe('WEBVTT\n\n');
  });
});
