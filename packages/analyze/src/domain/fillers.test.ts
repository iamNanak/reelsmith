import type { TranscriptWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { languageTag, markFillers } from './fillers.js';

function words(texts: string[]): TranscriptWord[] {
  return texts.map((text, i) => ({
    i,
    text,
    range: { startMs: i * 300, endMs: i * 300 + 200 },
    confidence: 0.9,
    filler: false,
  }));
}

function fillerTexts(texts: string[], language: string): string[] {
  return markFillers(words(texts), language)
    .filter((word) => word.filler)
    .map((word) => word.text);
}

describe('markFillers', () => {
  it('marks English hesitation sounds, including stretched and punctuated ones', () => {
    expect(
      fillerTexts(
        ['Um,', 'so', 'uh', 'today', 'Ummm...', 'hmm', 'Erm', 'uhh', 'ah,', 'umbrella'],
        'en',
      ),
    ).toEqual(['Um,', 'uh', 'Ummm...', 'hmm', 'Erm', 'uhh', 'ah,']);
  });

  it('does not mark discourse words that are often real speech', () => {
    expect(fillerTexts(['like', 'you', 'know', 'so', 'I', 'mean', 'well'], 'en')).toEqual([]);
  });

  it('marks Hindi hesitation sounds in Devanagari and Latin script', () => {
    expect(fillerTexts(['अं', 'तो', 'हम्म', 'उम्म', 'नहीं'], 'hi')).toEqual(['अं', 'हम्म', 'उम्म']);
    expect(fillerTexts(['umm', 'toh', 'hmm', 'acha'], 'hi-Latn')).toEqual(['umm', 'hmm']);
  });

  it('marks English-script hesitation sounds in any language', () => {
    expect(fillerTexts(['um', 'bonjour'], 'fr')).toEqual(['um']);
  });

  it('keeps everything else of the word unchanged', () => {
    const [first] = markFillers(words(['uh']), 'en');
    expect(first).toEqual({ ...words(['uh'])[0], filler: true });
  });
});

describe('languageTag', () => {
  it('keeps the whisper code when the script is the usual one', () => {
    expect(languageTag('en', ['Hello', 'there'])).toBe('en');
    expect(languageTag('hi', ['नहीं', 'हैं', 'Wikipedia'])).toBe('hi');
  });

  it('tags romanised Hindi as hi-Latn', () => {
    expect(languageTag('hi', ['aaj', 'hum', 'Wikipedia', 'ke', 'baare', 'mein'])).toBe('hi-Latn');
  });

  it('falls back to und when whisper gave nothing usable', () => {
    expect(languageTag('', [])).toBe('und');
    expect(languageTag('hi', [])).toBe('hi');
  });
});
