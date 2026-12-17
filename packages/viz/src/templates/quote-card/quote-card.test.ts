import type { DisplayText } from '../../domain/display-list.js';
import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { frameAt, ofKind, SETTLE_AT_MS, visualOf } from '../../../test/support/frames.js';

const QUOTE = 'Ship small. Ship daily. Let users tell you what is next.';
const visual = visualOf('quote-card', { quote: QUOTE, author: 'A founder' });

function quoteLines(atMs: number): DisplayText[] {
  return ofKind(frameAt(visual, atMs), 'text').filter(
    (t) =>
      t.align === 'left' && t.opacity === undefined && t.text !== '“' && !t.text.startsWith('—'),
  );
}

describe('quote-card', () => {
  it('reveals the quote word by word and is fully lit by the stressed word', () => {
    const settled = ofKind(frameAt(visual, SETTLE_AT_MS), 'text');
    const dim = settled.filter((t) => t.opacity === 0.25);
    expect(dim.length).toBeGreaterThan(1);
    for (const line of dim) {
      expect(
        settled.some((t) => t.opacity !== 0.25 && t.text === line.text && t.y === line.y),
      ).toBe(true);
    }
    const early = quoteLines(1500);
    const litWords = early.map((t) => t.text.split(' ').length).reduce((a, b) => a + b, 0);
    expect(litWords).toBeGreaterThan(0);
    expect(litWords).toBeLessThan(QUOTE.split(' ').length);
    for (const bright of early) {
      const line = dim.find((d) => d.y === bright.y)?.text ?? '';
      expect(line.startsWith(bright.text)).toBe(true);
      expect(line === bright.text || line[bright.text.length] === ' ').toBe(true);
    }
  });

  it('keeps a dim copy of every line under the lit words', () => {
    const settled = ofKind(frameAt(visual, SETTLE_AT_MS), 'text');
    const dim = settled.filter((t) => t.opacity === 0.25);
    for (const line of dim) {
      const bright = settled.filter(
        (t) => t.text === line.text && t.opacity !== 0.25 && t.y === line.y,
      );
      expect(bright).toHaveLength(1);
      expect(bright[0]).toMatchObject({ x: line.x, align: 'left', font: line.font });
      expect(line.align).toBe('left');
    }
  });

  it('draws the quote mark in accent and nothing else in accent', () => {
    const items = frameAt(visual, SETTLE_AT_MS).items;
    const accent = items.filter((i) => 'color' in i && i.color === 'accent');
    expect(accent).toHaveLength(1);
    expect(accent[0]).toMatchObject({ kind: 'text', text: '“' });
  });

  it('rejects a quote over 160 characters', () => {
    const issues = validateVisual(visualOf('quote-card', { quote: 'x'.repeat(161) }));
    expect(issues[0]).toMatchObject({ code: 'SLOT_INVALID', path: 'data.quote' });
    expect(issues[0]?.message).toContain('at most 160 characters');
  });
});
