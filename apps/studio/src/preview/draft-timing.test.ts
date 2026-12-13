import { describe, expect, it } from 'vitest';
import { createDraftTiming, editDelayMs, REVISE_DELAY_MS } from './draft-timing.js';

describe('editDelayMs (QA NEW-4)', () => {
  it('a revise answer (a new saved plan) drafts almost at once, not after the quiet time', () => {
    expect(REVISE_DELAY_MS).toBeLessThanOrEqual(50);
    expect(editDelayMs({ before: 'p1', after: 'p2', debounceMs: 800 })).toBe(REVISE_DELAY_MS);
    expect(editDelayMs({ before: undefined, after: 'p1', debounceMs: 800 })).toBe(REVISE_DELAY_MS);
  });

  it('other edits (options, canvas) keep the quiet time', () => {
    expect(editDelayMs({ before: 'p1', after: 'p1', debounceMs: 800 })).toBe(800);
  });
});

describe('createDraftTiming', () => {
  it('logs each step with the time since the plan answer, under one prefix', () => {
    let now = 100;
    const lines: unknown[][] = [];
    const timing = createDraftTiming({ now: () => now, sink: (...args) => lines.push(args) });
    timing.plan('p2');
    now = 350;
    timing.step('draft replied', { window: 0, tookMs: 200 });
    expect(lines).toEqual([
      ['[draft-timing]', 'plan answer', { planId: 'p2', sincePlanMs: 0 }],
      ['[draft-timing]', 'draft replied', { window: 0, tookMs: 200, sincePlanMs: 250 }],
    ]);
  });
});
