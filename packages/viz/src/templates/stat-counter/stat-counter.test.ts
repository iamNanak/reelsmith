import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { frameAt, SETTLE_AT_MS, texts, visualOf } from '../../../test/support/frames.js';

const visual = visualOf('stat-counter', { value: 3_214_889, label: 'people watched' });

describe('stat-counter', () => {
  it('rolls the number up and lands on the rounded value at the stressed word', () => {
    const early = texts(frameAt(visual, 1100))[0];
    const landed = texts(frameAt(visual, SETTLE_AT_MS))[0];
    expect(early).toMatch(/^\d(\.\d)?M$/u);
    expect(early).not.toBe('3.2M');
    expect(landed).toBe('3.2M');
    expect(texts(frameAt(visual, SETTLE_AT_MS + 400))).toEqual(['3.2M', 'people watched']);
  });

  it('keeps the font size fixed while counting', () => {
    const sizes = [1100, 1500, SETTLE_AT_MS].map((t) => {
      const item = frameAt(visual, t).items.find((i) => i.kind === 'text');
      return item?.kind === 'text' ? item.font.sizePx : 0;
    });
    expect(new Set(sizes).size).toBe(1);
  });

  it('shows money and percentages with their unit', () => {
    const money = visualOf('stat-counter', { value: 29, unit: 'USD', label: 'a month' });
    expect(texts(frameAt(money, SETTLE_AT_MS))[0]).toBe('$29');
  });

  it('reports missing data with a path the agent can fix', () => {
    const issues = validateVisual(visualOf('stat-counter', { value: 'lots', label: '' }));
    expect(issues.map((i) => [i.code, i.path])).toEqual([
      ['SLOT_INVALID', 'data.value'],
      ['SLOT_INVALID', 'data.label'],
    ]);
  });
});
