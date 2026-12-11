import { describe, expect, it } from 'vitest';
import { matchSpoken, sameWord, wordKey, type HeardWord } from './quote-match.js';

const heard = (line: string, from = 0): HeardWord[] =>
  line
    .split(' ')
    .map((text, i) => ({ text, startMs: from + i * 300, endMs: from + i * 300 + 250 }));
const card = (text: string) => text.split(/\s+/u);
const words = (cardText: string, line: string) =>
  matchSpoken(card(cardText), heard(line)).map((m) => card(cardText)[m.word]);

const EXCERPT =
  '“Released in Chinese cinemas on October 23, Sanxingdui: Future Past had earned just 1.41 million yuan (approximately US$210,000) by October 29.”';

describe('wordKey and sameWord', () => {
  it('ignores case, punctuation and number separators', () => {
    expect(wordKey('“Released')).toBe('released');
    expect(wordKey('US$210,000)')).toBe('us210000');
    expect(sameWord(wordKey('1.41'), wordKey('1,41'))).toBe(true);
    expect(sameWord(wordKey('210,000'), wordKey('US$210,000)'))).toBe(true);
  });

  it('forgives one slip in a long word but never in a number', () => {
    expect(sameWord('sanxingdui', 'sanxingdu')).toBe(true);
    expect(sameWord('cinema', 'cinemas')).toBe(true);
    expect(sameWord('1', '2')).toBe(false);
    expect(sameWord('141', '142')).toBe(false);
    expect(sameWord('cat', 'car')).toBe(false);
  });
});

describe('matchSpoken', () => {
  it('finds the span read aloud, with each word timed as heard', () => {
    const matches = matchSpoken(card(EXCERPT), heard('it earned just 1,41 million yuan by', 1000));
    expect(matches.map((m) => card(EXCERPT)[m.word])).toEqual([
      'earned',
      'just',
      '1.41',
      'million',
      'yuan',
    ]);
    expect(matches[0]).toMatchObject({ startMs: 1300, endMs: 1550 });
  });

  it('keeps going over a word the speaker skips, growing it in the gap', () => {
    const matches = matchSpoken(
      card('earned just 1.41 million yuan'),
      heard('earned 1.41 million'),
    );
    expect(matches.map((m) => m.word)).toEqual([0, 1, 2, 3]);
    expect(matches[1]).toEqual({ word: 1, startMs: 250, endMs: 300 });
  });

  it('matches a headline and an excerpt read at different times', () => {
    const text = 'Vidu powers the first AI film . “Earned 1.41 million yuan.”';
    expect(words(text, 'so Vidu says and it earned 1.41 million')).toEqual([
      'Vidu',
      '“Earned',
      '1.41',
      'million',
    ]);
  });

  it('highlights nothing when no content word is read, or only stopwords line up', () => {
    expect(matchSpoken(card(EXCERPT), heard('nobody went to see this movie'))).toEqual([]);
    expect(matchSpoken(card('the film of the year'), heard('in the end of the day'))).toEqual([]);
    expect(matchSpoken(card(EXCERPT), [])).toEqual([]);
  });

  it('gives the same answer every time', () => {
    const line = heard('earned just 1.41 million yuan yuan by October');
    expect(matchSpoken(card(EXCERPT), line)).toEqual(matchSpoken(card(EXCERPT), line));
  });
});
