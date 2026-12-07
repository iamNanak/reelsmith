import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { frameAt, ofKind, SETTLE_AT_MS, texts, visualOf } from '../../../test/support/frames.js';

const visual = visualOf('progress-ring', { value: 3, max: 4, label: 'of creators quit' });

describe('progress-ring', () => {
  it('fills the ring to the share and counts the percentage up', () => {
    expect(texts(frameAt(visual, 1100))[0]).not.toBe('75%');
    expect(texts(frameAt(visual, SETTLE_AT_MS))).toEqual(['75%', 'of creators quit']);
    const paths = ofKind(frameAt(visual, SETTLE_AT_MS), 'path');
    expect(paths.map((p) => p.stroke?.color)).toEqual(['neutral', 'accent']);
    // Three quarters of a circle: a large-arc flag in the SVG arc command.
    expect(paths[1]?.d).toMatch(/A[\d.]+,[\d.]+,0,1,1,/u);
  });

  it('treats value as a percentage by default and rejects more than the whole', () => {
    expect(
      texts(
        frameAt(visualOf('progress-ring', { value: 68, label: 'of viewers' }), SETTLE_AT_MS),
      )[0],
    ).toBe('68%');
    const over = validateVisual(visualOf('progress-ring', { value: 120, label: 'of viewers' }));
    expect(over[0]).toMatchObject({ code: 'SLOT_INVALID', path: 'data.value' });
  });

  it('puts the label beside the ring on a lower plate', () => {
    const plate = frameAt(
      visualOf('progress-ring', { value: 40, label: 'done' }, 'lower-plate'),
      SETTLE_AT_MS,
      '16:9',
    );
    const label = ofKind(plate, 'text').find((t) => t.text === 'done');
    expect(label?.align).toBe('left');
  });
});
