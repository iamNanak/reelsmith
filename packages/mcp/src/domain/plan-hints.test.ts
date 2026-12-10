import type { TranscriptWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { hintLines, transcriptHints } from './hint-lines.js';
import { beatHints, emphasisHints, misheardHints } from './plan-hints.js';
import { isGluePhrase, isGlueWord, isNumberWord, isProperNoun } from './word-kinds.js';

/** Words 400 ms apart; "text@0.5" sets the confidence. */
function words(script: string): TranscriptWord[] {
  return script.split(' ').map((token, i) => {
    const [text = '', confidence = '0.98'] = token.split('@');
    const startMs = i * 400;
    return {
      i,
      text,
      range: { startMs, endMs: startMs + 350 },
      confidence: Number(confidence),
      filler: false,
    };
  });
}

describe('word kinds', () => {
  it('knows glue words, case and punctuation aside', () => {
    expect(['THE', 'its', 'On,', 'gets', 'a'].every(isGlueWord)).toBe(true);
    expect(['brutal.', 'permit', 'Vidu'].some(isGlueWord)).toBe(false);
    expect(isGluePhrase('ON THE')).toBe(true);
    expect(isGluePhrase('THE FIGHT')).toBe(false);
  });

  it('knows numbers in digits and words', () => {
    expect(['100-minute', '15', '$5T', 'hundred'].every(isNumberWord)).toBe(true);
    expect(isNumberWord('film')).toBe(false);
  });

  it('counts capitals as names only inside a sentence', () => {
    const w = words('It opened in China. Then it closed');
    expect(isProperNoun(w, 3)).toBe(true);
    expect(isProperNoun(w, 4)).toBe(false);
    expect(isProperNoun(w, 0)).toBe(false);
  });
});

describe('beatHints', () => {
  it('splits speech into 4–6 s beats and never offers glue words', () => {
    const w = words(
      'A 100-minute film just opened across China, not one actor was on set. It is called the first AI cast film. Because the big screen is brutal. Send this to the friend.',
    );
    const beats = beatHints(w);
    expect(beats.length).toBeGreaterThanOrEqual(3);
    for (const beat of beats) {
      expect(beat.endMs - beat.startMs).toBeLessThanOrEqual(6_400);
      expect(beat.candidates.every((c) => !isGlueWord(c.text))).toBe(true);
    }
    expect(beats[0]?.candidates[0]).toMatchObject({ text: '100-minute', kind: 'number' });
  });

  it('ranks numbers, then names, then stressed words', () => {
    const [beat] = beatHints(words('Even Vidu leans on up to 15 references.'));
    expect(beat?.candidates.map((c) => c.kind)).toEqual(['number', 'name', 'stressed']);
  });

  it('suggests emphasis on numbers and each beat best word', () => {
    const w = words('Even Vidu leans on up to 15 references. It was brutal. Then 2 more came.');
    expect(emphasisHints(w, beatHints(w))).toEqual([6, 12]);
  });
});

describe('misheardHints', () => {
  it('grows a low-confidence name into its phrase and finds where it is said again', () => {
    const w = words(
      "It's called San Xing@0.65 Dwe,@0.49 a film from VDU.@0.53 And VDU claims more. Even VDU's preview.",
    );
    const hints = misheardHints(w);
    expect(hints.map((h) => h.text)).toEqual(['San Xing Dwe', 'VDU']);
    expect(hints[0]).toMatchObject({ words: [2, 3, 4], confidence: 0.49 });
    expect(hints[1]?.alsoAt).toEqual([10, 14]);
  });

  it('ignores unsure glue words and confident names', () => {
    expect(misheardHints(words('He met a@0.5 friend in Paris'))).toEqual([]);
  });

  it('reads as reply lines with the replace nudge', () => {
    const text = hintLines(transcriptHints(words('It is called San Xing@0.65 Dwe.@0.49'))).join(
      '\n',
    );
    expect(text).toContain('featured-word candidates');
    expect(text).toContain('captions.replace');
    expect(text).toContain('3–5 "San Xing Dwe" (confidence 0.49)');
  });
});
