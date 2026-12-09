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

describe('captions.translation', () => {
  const segment = { startWord: 0, endWord: 3, text: 'So today I want' };

  it('accepts a translation and keeps it without adding defaults', () => {
    const result = withCaptions({ translation: { lang: 'hi-Latn', segments: [segment] } });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.captions.translation).toEqual({ lang: 'hi-Latn', segments: [segment] });
    }
  });

  it('accepts show: false and normalizes the text to NFC', () => {
    const result = withCaptions({
      translation: { lang: 'en', show: false, segments: [{ ...segment, text: ' Café ' }] },
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.captions.translation?.show).toBe(false);
      expect(result.value.captions.translation?.segments[0]?.text).toBe('Café');
    }
  });

  it('rejects a segment that ends before it starts, at the segment path', () => {
    expect(
      failurePaths({
        translation: { lang: 'en', segments: [{ startWord: 5, endWord: 2, text: 'x' }] },
      }),
    ).toContain('captions.translation.segments[0]');
  });

  it.each([
    ['no segments', { lang: 'en', segments: [] }],
    ['401 segments', { lang: 'en', segments: Array.from({ length: 401 }, () => segment) }],
    ['blank text', { lang: 'en', segments: [{ ...segment, text: '   ' }] }],
    ['121 characters', { lang: 'en', segments: [{ ...segment, text: 'a'.repeat(121) }] }],
    ['an unknown segment key', { lang: 'en', segments: [{ ...segment, color: 'red' }] }],
    ['an unknown translation key', { lang: 'en', segments: [segment], font: 'x' }],
    ['a bad language', { lang: 'english please', segments: [segment] }],
    ['a missing language', { segments: [segment] }],
  ])('rejects %s with a path under captions.translation', (_name, translation) => {
    const paths = failurePaths({ translation });

    expect(paths.length).toBeGreaterThan(0);
    expect(paths.every((path) => path.startsWith('captions.translation'))).toBe(true);
  });

  it('accepts exactly 400 segments of 120 characters', () => {
    const text = 'a'.repeat(120);
    const segments = Array.from({ length: 400 }, (_, i) => ({ startWord: i, endWord: i, text }));

    expect(withCaptions({ translation: { lang: 'pt-BR', segments } }).ok).toBe(true);
  });
});
