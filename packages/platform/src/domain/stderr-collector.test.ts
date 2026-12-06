import { describe, expect, it } from 'vitest';
import { createStderrCollector } from './stderr-collector.js';

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

function collect(chunks: readonly string[]): { lines: string[]; tail: string } {
  const lines: string[] = [];
  const collector = createStderrCollector({ onLine: (line) => lines.push(line) });
  for (const chunk of chunks) collector.push(bytes(chunk));
  collector.finish();
  return { lines, tail: collector.tail() };
}

describe('createStderrCollector', () => {
  it('splits output into lines across chunk boundaries', () => {
    expect(collect(['one\ntw', 'o\nthree']).lines).toEqual(['one', 'two', 'three']);
  });

  it('treats \\r and \\r\\n as line ends and skips empty lines', () => {
    expect(collect(['a\r\nb\r', '\nc\rd\n\n']).lines).toEqual(['a', 'b', 'c', 'd']);
  });

  it('decodes a multi-byte character split between chunks', () => {
    const all = bytes('日本\n');
    const lines: string[] = [];
    const collector = createStderrCollector({ onLine: (line) => lines.push(line) });
    collector.push(all.slice(0, 2));
    collector.push(all.slice(2));
    collector.finish();
    expect(lines).toEqual(['日本']);
  });

  it('keeps the whole text as the tail when it is small', () => {
    expect(collect(['warn\n', 'fail\n']).tail).toBe('warn\nfail\n');
  });

  it('keeps only the last limit bytes as the tail', () => {
    const collector = createStderrCollector({ limitBytes: 4 });
    collector.push(bytes('abc'));
    collector.push(bytes('defg'));
    expect(collector.tail()).toBe('defg');
    collector.push(bytes('0123456789'));
    expect(collector.tail()).toBe('6789');
  });

  it('works without a line callback', () => {
    const collector = createStderrCollector({});
    collector.push(bytes('x\n'));
    collector.finish();
    expect(collector.tail()).toBe('x\n');
  });
});
