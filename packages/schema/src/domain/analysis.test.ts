import { describe, expect, it } from 'vitest';
import { analysisInput } from '../../test/fixtures.js';
import { AnalysisSchema } from './analysis.js';

describe('AnalysisSchema', () => {
  it('accepts the fixture analysis', () => {
    expect(AnalysisSchema.safeParse(analysisInput).success).toBe(true);
  });

  it('rejects an unknown key', () => {
    expect(AnalysisSchema.safeParse({ ...analysisInput, extra: 1 }).success).toBe(false);
  });

  it('rejects a sha256 that is not 64 lowercase hex characters', () => {
    const media = { ...analysisInput.media, sha256: 'ABC' };
    expect(AnalysisSchema.safeParse({ ...analysisInput, media }).success).toBe(false);
  });

  it('rejects a rotation that is not a multiple of 90', () => {
    const media = { ...analysisInput.media, rotation: 45 };
    expect(AnalysisSchema.safeParse({ ...analysisInput, media }).success).toBe(false);
  });

  it('rejects a negative duration', () => {
    const media = { ...analysisInput.media, durationMs: -1 };
    expect(AnalysisSchema.safeParse({ ...analysisInput, media }).success).toBe(false);
  });

  it('rejects a word whose index does not match its position', () => {
    const words = analysisInput.transcript.words.map((word, i) =>
      i === 3 ? { ...word, i: 7 } : word,
    );
    const transcript = { ...analysisInput.transcript, words };
    const result = AnalysisSchema.safeParse({ ...analysisInput, transcript });
    expect(result.error?.issues[0]?.path).toEqual(['transcript', 'words', 3, 'i']);
  });

  it('rejects words that overlap or are out of time order', () => {
    const words = analysisInput.transcript.words.map((word, i) =>
      i === 4 ? { ...word, range: { startMs: 1750, endMs: 2100 } } : word,
    );
    const transcript = { ...analysisInput.transcript, words };
    const result = AnalysisSchema.safeParse({ ...analysisInput, transcript });
    expect(result.error?.issues[0]?.path).toEqual(['transcript', 'words', 4, 'range', 'startMs']);
  });

  it('accepts words that touch (one ends exactly when the next starts)', () => {
    const words = analysisInput.transcript.words.map((word, i) =>
      i === 4 ? { ...word, range: { startMs: 1800, endMs: 2100 } } : word,
    );
    const transcript = { ...analysisInput.transcript, words };
    expect(AnalysisSchema.safeParse({ ...analysisInput, transcript }).success).toBe(true);
  });
});
