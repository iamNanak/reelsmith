import { describe, expect, it } from 'vitest';
import { frameAt, visualOf } from '../../../test/support/frames.js';

/**
 * Absent = today: recorded from the template before `actions` and `value` existed. A versus with
 * neither must keep drawing exactly these items. Never update this snapshot to make it pass.
 */
const sides = {
  title: 'Agency or app',
  left: { label: 'Agency', points: ['$2,000 a month', 'Two weeks'] },
  right: { label: 'Reelsmith', points: ['Free', 'Two minutes'] },
};

describe('versus without actions', () => {
  for (const canvas of ['9:16', '16:9'] as const) {
    for (const layout of ['full-screen', 'split'] as const) {
      it(`draws today's items on ${canvas} ${layout}`, () => {
        const visual = visualOf('versus', sides, layout);
        const frames = [1000, 1500, 2160].map((ms) => frameAt(visual, ms, canvas).items);
        expect(frames).toMatchSnapshot();
      });
    }
  }
});
