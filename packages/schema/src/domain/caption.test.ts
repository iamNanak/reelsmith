import { describe, expect, it } from 'vitest';
import { planInput } from '../../test/fixtures.js';
import { parseEditPlan } from './parse-edit-plan.js';

function withCaptions(captions: unknown) {
  return parseEditPlan({ ...planInput, captions });
}

function failurePaths(captions: unknown): string[] {
  const result = withCaptions(captions);
  if (result.ok) {
    throw new Error('expected the captions to be rejected');
  }
  return result.error.map((issue) => issue.path);
}

describe('captions.preset and captions.tweaks', () => {
  it('leaves an existing plan without the new keys', () => {
    const result = parseEditPlan(planInput);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Object.keys(result.value.captions)).toEqual([
        'enabled',
        'emphasis',
        'overrides',
        'replace',
      ]);
    }
  });

  it('accepts a preset with tweaks', () => {
    const result = withCaptions({ preset: 'word-pop', tweaks: { pop: { scale: 1.2 } } });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.captions.preset).toBe('word-pop');
      expect(result.value.captions.tweaks).toEqual({ pop: { scale: 1.2 } });
    }
  });

  it('accepts every tweak at its limits', () => {
    const tweaks = {
      lines: { max: 2, chars: 28 },
      sizePx: 160,
      bottomY: 0,
      uppercase: false,
      pop: { scale: 1.05, ms: 300 },
    };

    expect(withCaptions({ tweaks }).ok).toBe(true);
    expect(withCaptions({ tweaks: { lines: 'word', sizePx: 1 } }).ok).toBe(true);
  });

  it.each(['keep', 'full'])('accepts pop spacing "%s"', (spacing) => {
    const result = withCaptions({ tweaks: { pop: { spacing } } });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.captions.tweaks).toEqual({ pop: { spacing } });
    }
  });

  it.each([
    ['an unknown pop spacing', { tweaks: { pop: { spacing: 'wide' } } }],
    ['pop.scale above 1.2', { tweaks: { pop: { scale: 1.5 } } }],
    ['lines.chars above 28', { tweaks: { lines: { max: 2, chars: 40 } } }],
    ['lines.max of 3', { tweaks: { lines: { max: 3, chars: 18 } } }],
    ['sizePx above 160', { tweaks: { sizePx: 161 } }],
    ['a preset that is not an id', { preset: 'Big Pop' }],
    ['an unknown tweak key', { tweaks: { color: '#fff' } }],
  ])('rejects %s with a path under captions', (_name, captions) => {
    const paths = failurePaths(captions);

    expect(paths.length).toBeGreaterThan(0);
    expect(paths.every((path) => path.startsWith('captions'))).toBe(true);
  });
});
