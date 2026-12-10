import type { TimelineWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { formatNumberWords } from './caption-number-words.js';
import { buildCaptionUnits } from './caption-units.js';

function words(line: string, gapAt?: number): TimelineWord[] {
  return line.split(' ').map((text, i) => {
    const startMs = i * 300 + (gapAt !== undefined && i >= gapAt ? 1000 : 0);
    const range = { startMs, endMs: startMs + 250 };
    return { i, text, emphasis: false, source: range, output: range };
  });
}

const shown = (units: ReturnType<typeof buildCaptionUnits>) => units.map((unit) => unit.text);

describe('formatNumberWords', () => {
  it('shows an amount as one unit that keeps every word and its timing', () => {
    const input = words('it costs five thousand dollars today');
    const out = formatNumberWords({ words: input, manual: new Set(), breaksMs: [] });
    const units = buildCaptionUnits(out);
    expect(shown(units)).toEqual(['it', 'costs', '$5,000', 'today']);
    const amount = units[2];
    expect(amount?.words).toEqual([2, 3, 4]);
    expect(amount?.startMs).toBe(600);
    expect(amount?.endMs).toBe(1450);
    expect(out.map((word) => word.output)).toEqual(input.map((word) => word.output));
  });

  it('keeps an emphasis on any spoken word of the amount', () => {
    const input = words('up forty percent').map((w) => (w.i === 2 ? { ...w, emphasis: true } : w));
    const units = buildCaptionUnits(
      formatNumberWords({ words: input, manual: new Set(), breaksMs: [] }),
    );
    expect(units.map((u) => [u.text, u.emphasis])).toEqual([
      ['up', false],
      ['40%', true],
    ]);
  });

  it('leaves words set by hand alone', () => {
    const input = words('five thousand dollars');
    const out = formatNumberWords({ words: input, manual: new Set([1]), breaksMs: [] });
    expect(out.map((word) => word.text)).toEqual(['five', 'thousand', 'dollars']);
    expect(out.some((word) => word.joinedTo !== undefined)).toBe(false);
  });

  it('never joins across a cut or a pause', () => {
    const cut = formatNumberWords({
      words: words('five thousand dollars'),
      manual: new Set(),
      breaksMs: [550],
    });
    expect(shown(buildCaptionUnits(cut))).toEqual(['5,000', 'dollars']);
    const paused = formatNumberWords({
      words: words('five thousand dollars', 2),
      manual: new Set(),
      breaksMs: [],
    });
    expect(shown(buildCaptionUnits(paused))).toEqual(['5,000', 'dollars']);
  });

  it('groups Hindi amounts the Indian way', () => {
    const out = formatNumberWords({
      words: words('पांच लाख रुपये'),
      language: 'hi',
      manual: new Set(),
      breaksMs: [],
    });
    expect(shown(buildCaptionUnits(out))).toEqual(['₹5,00,000']);
  });
});
