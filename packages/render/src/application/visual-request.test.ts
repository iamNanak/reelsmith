import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { billboardExample } from '../../test/fixtures/billboard-example.js';
import { setUpVisuals } from './visual-setup.js';
import { visualRequest } from './visual-request.js';

const { plan, timeline } = billboardExample();
const visual = {
  id: 'v1',
  template: 'counter',
  anchor: { startWord: 1, endWord: 1 },
  layout: 'lower-plate' as const,
  data: { value: 100 },
  theme: 'style-default',
};

function scheduled(slots: Record<string, unknown>) {
  const styled = { ...plan, visuals: [visual], style: { ...plan.style, slots } };
  const item = setUpVisuals(styled, timeline, () => ({ items: [] })).visuals[0];
  if (item === undefined) throw new Error('the visual is scheduled');
  return item;
}

describe('visualRequest', () => {
  const place = { size: canvasSize('9:16') };

  it('passes the reel motion family on to viz', () => {
    const request = visualRequest(scheduled({ motion: { family: 'pop' } }), 900, place);
    expect(request.family).toBe('pop');
  });

  it('leaves the family out when the reel sets none', () => {
    expect(visualRequest(scheduled({}), 900, place)).not.toHaveProperty('family');
  });
});
