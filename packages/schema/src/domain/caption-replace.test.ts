import { describe, expect, it } from 'vitest';
import {
  applyReplacements,
  replaceRuleKey,
  replaceWordKey,
  scanReplacements,
} from './caption-replace.js';

function words(...texts: string[]) {
  return texts.map((text, i) => ({ i, text }));
}

function apply(texts: string[], rules: { from: string; to: string }[], overridden: number[] = []) {
  return applyReplacements({ words: words(...texts), rules, overridden: new Set(overridden) });
}

describe('replaceWordKey', () => {
  it('lower-cases, applies NFC and drops edge punctuation', () => {
    expect(replaceWordKey('"Club,"')).toBe('club');
    expect(replaceWordKey('-printed')).toBe('printed');
    expect(replaceWordKey("don't")).toBe("don't");
    expect(replaceWordKey('Café'.normalize('NFD'))).toBe('café');
  });

  it('keeps Devanagari and emoji, dropping the danda', () => {
    expect(replaceWordKey('नमस्ते।')).toBe('नमस्ते');
    expect(replaceWordKey('🔥')).toBe('🔥');
  });

  it('is locale independent (dotted capital I stays a plain i)', () => {
    expect(replaceWordKey('INDIA')).toBe('india');
  });

  it('keys a rule by its normalised words', () => {
    expect(replaceRuleKey('  Wicked   CLUB. ')).toBe('wicked club');
  });
});

describe('applyReplacements', () => {
  it('replaces a two-word name and keeps the trailing punctuation', () => {
    expect(apply(['the', 'Wicked', 'club.'], [{ from: 'wicked club', to: 'Wiki Club' }])).toEqual([
      { words: [1, 2], text: 'Wiki Club.' },
    ]);
  });

  it('does not add punctuation when the replacement ends with its own', () => {
    expect(apply(['wicked', 'club.'], [{ from: 'Wicked Club', to: 'Wiki Club!' }])).toEqual([
      { words: [0, 1], text: 'Wiki Club!' },
    ]);
  });

  it('joins a split word', () => {
    expect(
      apply(['a', '3D', '-printed', 'case'], [{ from: '3D -printed', to: '3D-printed' }]),
    ).toEqual([{ words: [1, 2], text: '3D-printed' }]);
  });

  it('replaces every occurrence', () => {
    const texts = ['Wicked', 'Club', 'and', 'wicked', 'club', 'again'];
    expect(apply(texts, [{ from: 'Wicked Club', to: 'Wiki Club' }])).toEqual([
      { words: [0, 1], text: 'Wiki Club' },
      { words: [3, 4], text: 'Wiki Club' },
    ]);
  });

  it('matches Devanagari and Hinglish words', () => {
    const texts = ['मेरा', 'नाम', 'Nanak', 'है।'];
    expect(apply(texts, [{ from: 'nanak है', to: 'Nanak hai' }])).toEqual([
      { words: [2, 3], text: 'Nanak hai।' },
    ]);
  });

  it('matches emoji words', () => {
    expect(apply(['so', 'fire', '🔥'], [{ from: 'fire 🔥', to: 'lit 🔥' }])).toEqual([
      { words: [1, 2], text: 'lit 🔥' },
    ]);
  });

  it('matches a six-word phrase', () => {
    const texts = ['one', 'two', 'three', 'four', 'five', 'six', 'seven'];
    expect(apply(texts, [{ from: 'one two three four five six', to: '1-6' }])).toEqual([
      { words: [0, 1, 2, 3, 4, 5], text: '1-6' },
    ]);
  });

  it('never matches across a cut (transcript indexes must be consecutive)', () => {
    const kept = [
      { i: 0, text: 'Wicked' },
      { i: 2, text: 'Club' },
    ];
    const rules = [{ from: 'Wicked Club', to: 'Wiki Club' }];
    expect(applyReplacements({ words: kept, rules, overridden: new Set() })).toEqual([]);
  });

  it('needs kept filler words to be part of the phrase', () => {
    const texts = ['Wicked', 'um', 'Club'];
    expect(apply(texts, [{ from: 'Wicked Club', to: 'Wiki Club' }])).toEqual([]);
    expect(apply(texts, [{ from: 'Wicked um Club', to: 'Wiki Club' }])).toEqual([
      { words: [0, 1, 2], text: 'Wiki Club' },
    ]);
  });

  it('lets the longest rule win, then the first listed on a tie', () => {
    const rules = [
      { from: 'Wicked', to: 'Wiki' },
      { from: 'Wicked Club', to: 'Wiki Club' },
      { from: 'wicked club', to: 'WIKI CLUB' },
    ];
    expect(apply(['Wicked', 'Club'], rules)).toEqual([{ words: [0, 1], text: 'Wiki Club' }]);
  });

  it('never overlaps matches', () => {
    const rules = [
      { from: 'a b', to: 'AB' },
      { from: 'b c', to: 'BC' },
    ];
    expect(apply(['a', 'b', 'c'], rules)).toEqual([{ words: [0, 1], text: 'AB' }]);
  });

  it('skips a span that holds a per-word override, but a shorter rule may still apply', () => {
    const rules = [
      { from: 'Wicked Club', to: 'Wiki Club' },
      { from: 'Wicked', to: 'Wiki' },
    ];
    expect(apply(['Wicked', 'Club'], rules, [1])).toEqual([{ words: [0], text: 'Wiki' }]);
    expect(apply(['Wicked', 'Club'], rules.slice(0, 1), [0])).toEqual([]);
  });

  it('does nothing on an empty transcript or with no rules', () => {
    expect(apply([], [{ from: 'a', to: 'b' }])).toEqual([]);
    expect(apply(['a'], [])).toEqual([]);
  });
});

describe('scanReplacements', () => {
  it('reports rules that matched nothing, skipped spans and overlaps', () => {
    const rules = [
      { from: 'a b', to: 'AB' },
      { from: 'b c', to: 'BC' },
      { from: 'zzz', to: 'Z' },
      { from: 'd e', to: 'DE' },
    ];
    const scan = scanReplacements({
      words: words('a', 'b', 'c', 'd', 'e'),
      rules,
      overridden: new Set([4]),
    });
    expect(scan.applied).toEqual([{ rule: 0, start: 0, length: 2 }]);
    expect(scan.skipped).toEqual([{ rule: 3, start: 3, length: 2 }]);
    expect(scan.overlaps).toEqual([
      { loser: { rule: 1, start: 1, length: 2 }, winner: { rule: 0, start: 0, length: 2 } },
    ]);
    expect([...scan.matched].sort()).toEqual([0, 1, 3]);
  });
});
