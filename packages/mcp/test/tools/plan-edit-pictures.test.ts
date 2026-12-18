import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createVizVisualCatalog } from '../../src/adapters/viz-visual-catalog.adapter.js';
import { startHarness, type Harness } from '../harness.js';

let h: Harness;
let clipPath: string;
let analysisId: string;

beforeEach(async () => {
  h = await startHarness({ overrides: { visuals: createVizVisualCatalog() } });
  clipPath = await h.clip('take1.mov', 'original bytes');
  analysisId = String((await h.call('analyze', { clipPath })).structured['analysisId']);
});

afterEach(async () => {
  await h.close();
});

describe('plan_edit pictures', () => {
  it('warns PICTURES_DROPPED when a split versus has no room for its pictures', async () => {
    const visual = {
      id: 'viz-1',
      template: 'versus',
      anchor: { startWord: 10, endWord: 12 },
      layout: 'split',
      data: {
        left: { label: 'Rent', points: ['Flexible'], image: 'icon:house' },
        right: { label: 'Buy', points: ['Yours'], image: 'icon:key' },
      },
    };
    const result = await h.call('plan_edit', {
      plan: h.plan(clipPath, analysisId, { visuals: [visual] }),
    });
    expect(result.isError).toBe(false);
    const warnings = result.structured['warnings'] as { code: string; severity: string }[];
    const dropped = warnings.filter((w) => w.code === 'PICTURES_DROPPED');
    expect(dropped).toHaveLength(1);
    expect(dropped[0]?.severity).toBe('warning');
    expect(result.structured['planId']).toBeDefined();
  });
});
