import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { frameAt, ofKind, texts, visualOf } from '../../../test/support/frames.js';

const visual = visualOf('steps-list', { steps: ['Hook fast', 'Cut pauses', 'Ask a question'] });

describe('steps-list', () => {
  it('ticks the steps in one by one, newest in the accent colour', () => {
    expect(texts(frameAt(visual, 1000))).toEqual(['1', 'Hook fast']);
    const later = frameAt(visual, 3000);
    expect(texts(later)).toEqual(['1', 'Hook fast', '2', 'Cut pauses', '3', 'Ask a question']);
    expect(ofKind(later, 'path').map((p) => p.fill)).toEqual(['neutral', 'neutral', 'accent']);
  });

  it('allows 2 to 6 steps', () => {
    expect(validateVisual(visualOf('steps-list', { steps: ['Only one'] }))[0]?.path).toBe(
      'data.steps',
    );
    const seven = Array.from({ length: 7 }, (_, i) => `Step ${String(i)}`);
    expect(validateVisual(visualOf('steps-list', { steps: seven }))[0]?.message).toBe(
      'at most 6 steps stay readable',
    );
  });

  it('flags a step too long for two lines', () => {
    const long = visualOf('steps-list', {
      steps: ['Short', 'Write a hook that stops the scroll today'],
    });
    expect(validateVisual(long)[0]).toMatchObject({ code: 'TEXT_TOO_LONG', path: 'data.steps[1]' });
  });
});
