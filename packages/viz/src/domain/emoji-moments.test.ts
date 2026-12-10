import { describe, expect, it } from 'vitest';
import { packEmojis } from './emoji-assets.js';
import { EMOJI_TABLE, tableEmojis } from './emoji-keywords.js';
import { emojiCode, emojiRowFor, pickEmojiPops, type EmojiWord } from './emoji-moments.js';

/** Words one per second from `startMs`, emphasis on the indexes given. */
function words(texts: readonly string[], emphasis: readonly number[] = []): EmojiWord[] {
  return texts.map((text, i) => ({
    i,
    text,
    emphasis: emphasis.includes(i),
    output: { startMs: i * 1000, endMs: i * 1000 + 400 },
  }));
}

describe('the emoji table', () => {
  it('maps every word once, lowercase, and the pack holds every emoji it uses', () => {
    const all = EMOJI_TABLE.flatMap((row) => row.words);
    expect(new Set(all).size).toBe(all.length);
    expect(all.every((word) => word === word.toLowerCase())).toBe(true);
    expect(packEmojis()).toEqual(tableEmojis());
  });
});

describe('emojiRowFor', () => {
  it('reads English and Hinglish words, with punctuation, plurals and possessives', () => {
    expect(emojiRowFor('Money!')?.emoji).toBe('1f4b0');
    expect(emojiRowFor('paisa,')?.emoji).toBe('1f4b0');
    expect(emojiRowFor('jokes')?.emoji).toBe('1f602');
    expect(emojiRowFor("AI's")?.emoji).toBe('1f916');
    expect(emojiRowFor('pyaar')?.emoji).toBe('2764');
    expect(emojiRowFor('the')).toBeUndefined();
  });

  it('reads money and percentages from numbers', () => {
    expect(emojiRowFor('$500')?.emoji).toBe('1f4b0');
    expect(emojiRowFor('₹20')?.emoji).toBe('1f4b0');
    expect(emojiRowFor('40%')?.emoji).toBe('1f4c8');
    expect(emojiRowFor('1999')).toBeUndefined();
  });
});

describe('emojiCode', () => {
  it('accepts a glyph or a code point and drops FE0F', () => {
    expect(emojiCode('🔥')).toBe('1f525');
    expect(emojiCode('❤️')).toBe('2764');
    expect(emojiCode('U+1F525')).toBe('1f525');
    expect(emojiCode('emoji_u1f525')).toBe('1f525');
    expect(emojiCode('fire')).toBeUndefined();
    expect(emojiCode('')).toBeUndefined();
  });
});

describe('pickEmojiPops', () => {
  it('pops on key words, at their start, at most one per 5 s', () => {
    const pops = pickEmojiPops(words(['money', 'fire', 'x', 'x', 'x', 'x', 'love']));
    expect(pops).toEqual([
      { word: 1, atMs: 1000, emoji: '1f525' },
      { word: 6, atMs: 6000, emoji: '2764' },
    ]);
  });

  it('prefers emotional peaks, then emphasis, then the earlier word', () => {
    const plain = pickEmojiPops(words(['money', 'idea']));
    expect(plain.map((p) => p.word)).toEqual([0]);
    const stressed = pickEmojiPops(words(['money', 'idea'], [1]));
    expect(stressed.map((p) => p.word)).toEqual([1]);
  });

  it('lets the agent add, replace and remove pops', () => {
    const texts = ['money', 'x', 'x', 'x', 'x', 'x', 'x', 'fire'];
    const pops = pickEmojiPops(words(texts), {
      overrides: [
        { word: 0, emoji: null },
        { word: 3, emoji: '🎯' },
        { word: 7, emoji: '1f602' },
      ],
    });
    expect(pops).toEqual([
      { word: 3, atMs: 3000, emoji: '1f3af' },
      { word: 7, atMs: 7000, emoji: '1f602' },
    ]);
  });

  it('honours a custom gap and is deterministic', () => {
    const list = words(['fire', 'money', 'love', 'idea']);
    expect(pickEmojiPops(list, { minGapMs: 1000 })).toHaveLength(4);
    expect(pickEmojiPops(list)).toEqual(pickEmojiPops(list));
  });
});
