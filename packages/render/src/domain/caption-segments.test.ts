import { describe, expect, it } from 'vitest';
import { drawsTranslation } from './caption-segments.js';

describe('drawsTranslation', () => {
  const translation = { lang: 'en', segments: [{ startWord: 0, endWord: 1, text: 'Hi' }] };

  it('is true only with captions on, a translation, and show not false (R2)', () => {
    expect(drawsTranslation({ enabled: true, translation })).toBe(true);
    expect(drawsTranslation({ enabled: true, translation: { ...translation, show: true } })).toBe(
      true,
    );
    expect(drawsTranslation({ enabled: true, translation: { ...translation, show: false } })).toBe(
      false,
    );
    expect(drawsTranslation({ enabled: false, translation })).toBe(false);
    expect(drawsTranslation({ enabled: true })).toBe(false);
  });
});
