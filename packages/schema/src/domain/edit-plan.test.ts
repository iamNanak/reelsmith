import { describe, expect, it } from 'vitest';
import { parseEditPlan } from './parse-edit-plan.js';

const minimalPlan = {
  version: 1,
  source: { kind: 'clip', path: '/tmp/take1.mov' },
  styleId: 'billboard',
  canvases: ['9:16'],
};

describe('parseEditPlan', () => {
  it('accepts a minimal plan and fills defaults', () => {
    const result = parseEditPlan(minimalPlan);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.cuts).toEqual([]);
      expect(result.value.audio.effects).toEqual([]);
    }
  });

  it('accepts the VizSpec example from the brief', () => {
    const visual = {
      template: 'comparison-bars',
      anchor: { startWord: 41, endWord: 52 },
      layout: 'behind-speaker',
      data: { title: 'Monthly cost', unit: 'USD', items: [] },
      theme: 'style-default',
    };

    const result = parseEditPlan({ ...minimalPlan, visuals: [visual] });

    expect(result.ok).toBe(true);
  });

  it('rejects a time range that ends before it starts', () => {
    const cut = { range: { startMs: 500, endMs: 100 }, reason: 'filler' };

    const result = parseEditPlan({ ...minimalPlan, cuts: [cut] });

    expect(result.ok).toBe(false);
  });

  it('rejects an unknown canvas', () => {
    const result = parseEditPlan({ ...minimalPlan, canvases: ['2:1'] });

    expect(result.ok).toBe(false);
  });

  it('rejects music ducking outside 10–14 dB', () => {
    const audio = { music: { trackId: 'lofi-01', duckDb: 30 } };

    const result = parseEditPlan({ ...minimalPlan, audio });

    expect(result.ok).toBe(false);
  });
});
