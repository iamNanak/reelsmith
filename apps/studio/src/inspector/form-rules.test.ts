import { describe, expect, it } from 'vitest';
import { lutChoices, scrollAfter } from './form-rules.js';

describe('scrollAfter (inspector redraw)', () => {
  it('the same tab keeps its scroll position', () => {
    expect(scrollAfter({ from: 'audio', to: 'audio', scrollTop: 420 })).toBe(420);
  });

  it('a new tab starts at the top', () => {
    expect(scrollAfter({ from: 'audio', to: 'look', scrollTop: 420 })).toBe(0);
    expect(scrollAfter({ from: undefined, to: 'look', scrollTop: 420 })).toBe(0);
  });
});

describe('lutChoices (Look)', () => {
  it('lists neutral once, first, even when the catalogue has its own', () => {
    const { base } = lutChoices([
      { id: 'neutral', title: 'Neutral' },
      { id: 'warm', title: 'Warm film' },
    ]);
    expect(base.map((o) => o.value)).toEqual(['neutral', 'warm']);
    expect(base[0]?.label).toBe('neutral (no look)');
    expect(base[1]?.label).toBe('warm — Warm film');
  });

  it('a LUT without a title shows its id', () => {
    expect(lutChoices([{ id: 'teal', title: '' }]).base[1]?.label).toBe('teal');
  });

  it('span looks have no neutral; their default is the first real LUT', () => {
    const choices = lutChoices([
      { id: 'neutral', title: '' },
      { id: 'warm', title: '' },
      { id: 'cool', title: '' },
    ]);
    expect(choices.span.map((o) => o.value)).toEqual(['warm', 'cool']);
    expect(choices.spanDefault).toBe('warm');
  });

  it('no LUTs: only neutral for the base, nothing for spans', () => {
    const choices = lutChoices([]);
    expect(choices.base.map((o) => o.value)).toEqual(['neutral']);
    expect(choices.span).toEqual([]);
    expect(choices.spanDefault).toBeUndefined();
  });
});
