import { describe, expect, it } from 'vitest';
import { findNumberSpans } from './spoken-numbers.js';

/** The line with each span's words replaced by its text, spans in | |. */
function shown(line: string, language?: string): string {
  const words = line.split(' ');
  const spans = findNumberSpans(words, language === undefined ? {} : { language });
  const out: string[] = [];
  let at = 0;
  for (const span of spans) {
    out.push(...words.slice(at, span.start), `|${span.text}|`);
    at = span.end;
  }
  return [...out, ...words.slice(at)].join(' ');
}

describe('findNumberSpans', () => {
  it.each([
    ['gold is at five thousand dollars, up', 'gold is at |$5,000,| up'],
    ['up forty percent since', 'up |40%| since'],
    ['up forty per cent', 'up |40%|'],
    ['back in nineteen ninety one', 'back in |1991|'],
    ['in twenty twenty four we', 'in |2024| we'],
    ['in two thousand twenty four we', 'in |2024| we'],
    ['about three point five percent', 'about |3.5%|'],
    ['it cost $3.5 today', 'it cost |$3.50| today'],
    ['five million dollars raised', '|$5 million| raised'],
    ['a thousand people', '|1,000| people'],
    ['ten to twenty percent', '|10–20%|'],
    ['five to ten thousand dollars', '|$5,000–10,000|'],
    ['a 100-minute film', 'a 100-minute film'],
    ['it took forty minutes', 'it took |40 minutes|'],
    ['it took 40 minutes', 'it took |40 minutes|'],
    ['one day I went', 'one day I went'],
    ['three times a day', 'three times a day'],
    ['one of them', 'one of them'],
    ['twenty five people came', '|25| people came'],
    ['5000 users', '|5,000| users'],
    ['in 2024 we', 'in 2024 we'],
    ['about 10% more', 'about 10% more'],
    ['five hundred and twenty', '|520|'],
    ['five, six', 'five, six'],
  ])('%s', (line, expected) => {
    expect(shown(line)).toBe(expected);
  });

  it.each([
    ['fifteen lakh rupees', '|₹15,00,000|'],
    ['Rs 500 only', '|₹500| only'],
    ['₹1500000 tak', '|₹15,00,000| tak'],
    ['do lakh rupaye', '|₹2,00,000|'],
    ['dedh lakh ka', '|1,50,000| ka'],
    ['paanch crore', '|5 crore|'],
    ['पांच लाख रुपये', '|₹5,00,000|'],
    ['डेढ़ लाख', '|1,50,000|'],
    ['दो से तीन लाख', '|2,00,000–3,00,000|'],
    ['बीस प्रतिशत', '|20%|'],
    ['पचास हज़ार रुपए', '|₹50,000|'],
    ['दो लोग', 'दो लोग'],
    ['do baje', 'do baje'],
    ['bees percent tak', '|20%| tak'],
    ['Rs 999 only', '|₹999| only'],
    ['two point five crore rupees', '|₹2.5 crore|'],
  ])('Indian: %s', (line, expected) => {
    expect(shown(line)).toBe(expected);
  });

  it('groups every amount the Indian way in Hindi speech', () => {
    expect(shown('1500000 log', 'hi')).toBe('|15,00,000| log');
    expect(shown('1500000 people')).toBe('|1,500,000| people');
  });
});
