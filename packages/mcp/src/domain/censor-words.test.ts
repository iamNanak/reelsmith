import { describe, expect, it } from 'vitest';
import { DEFAULT_CENSOR_WORDS, findCensoredWords, maskWord } from './censor-words.js';

const words = (text: string) => text.split(' ').map((t, i) => ({ i, text: t }));

describe('findCensoredWords', () => {
  it('finds default words in any case, inflected forms of a prefix entry, with punctuation', () => {
    const found = findCensoredWords(words('What the Fuck, this is fucking shit.'), {
      defaults: true,
      words: [],
    });
    expect(found).toEqual([2, 5, 6]);
  });

  it('never matches inside an ordinary word', () => {
    const text = 'Scunthorpe assist class shiitake Dickens Randi Lauda hello';
    expect(findCensoredWords(words(text), { defaults: true, words: [] })).toEqual([]);
  });

  it('knows common Hinglish, romanised and in Devanagari', () => {
    const text = 'yeh chutiya hai bhenchod aur बहनचोद madarchod';
    expect(findCensoredWords(words(text), { defaults: true, words: [] })).toEqual([1, 3, 5, 6]);
  });

  it("treats whisper's own masked words (f***, f**king) as profanity", () => {
    expect(
      findCensoredWords(words('a f*** b f**king c 5*'), { defaults: true, words: [] }),
    ).toEqual([1, 3]);
  });

  it('adds custom words (exact, or a prefix with *) and can skip the default list', () => {
    const text = 'The actor acted like an actress. Fuck';
    expect(findCensoredWords(words(text), { defaults: false, words: ['Actor', 'act*'] })).toEqual([
      1, 2, 5,
    ]);
    expect(findCensoredWords(words(text), { defaults: true, words: ['actor'] })).toEqual([1, 6]);
  });

  it('keeps the default list short and free of mild words', () => {
    expect(DEFAULT_CENSOR_WORDS.length).toBeLessThan(60);
    expect(DEFAULT_CENSOR_WORDS).not.toContain('damn');
    expect(DEFAULT_CENSOR_WORDS).not.toContain('hell');
  });
});

describe('maskWord', () => {
  it('keeps the first letter and the edge punctuation', () => {
    expect(maskWord('fuck')).toBe('f***');
    expect(maskWord('Fucking,')).toBe('F******,');
    expect(maskWord('"shit!"')).toBe('"s***!"');
  });

  it('counts letters as people see them, so Devanagari masks cleanly', () => {
    expect(maskWord('बहनचोद')).toBe('ब****');
  });

  it('leaves an already-masked word as it is', () => {
    expect(maskWord('f***')).toBe('f***');
  });
});
