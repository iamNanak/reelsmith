import { describe, expect, it } from 'vitest';
import { emojiAssetManifest } from './emoji-assets.js';
import { EMOJI_TABLE, GLUE_WORDS, tableEmojis } from './emoji-keywords.js';
import { pickEmojiPops, type EmojiWord } from './emoji-moments.js';

describe('the grown emoji table', () => {
  it('has 115 to 125 emojis', () => {
    expect(tableEmojis().length).toBeGreaterThanOrEqual(115);
    expect(tableEmojis().length).toBeLessThanOrEqual(125);
  });

  it('gives no word to two rows', () => {
    const all = EMOJI_TABLE.flatMap((row) => row.words);
    expect(new Set(all).size).toBe(all.length);
  });

  it('never triggers on a glue word', () => {
    const all = new Set(EMOJI_TABLE.flatMap((row) => row.words));
    expect(GLUE_WORDS.filter((word) => all.has(word))).toEqual([]);
  });

  it('pins every pack file with a sha256, a size and the pinned commit', () => {
    const files = emojiAssetManifest().entries[0]?.files ?? [];
    expect(files.length).toBe(tableEmojis().length);
    for (const file of files) {
      expect(file.sha256).toMatch(/^[0-9a-f]{64}$/u);
      expect(file.size).toBeGreaterThan(0);
      expect(file.url).toContain('e20cbc2bbec1926686be9f9bee7d1d2cfa1fea0e');
    }
  });

  it('never pops a glyph-only row', () => {
    const glyphOnly = EMOJI_TABLE.filter((row) => row.words.length === 0);
    expect(glyphOnly.length).toBeGreaterThan(0);
    for (const row of glyphOnly) {
      const spoken: EmojiWord[] = row.name.split(' ').map((text, i) => ({
        i,
        text,
        output: { startMs: i * 6000, endMs: i * 6000 + 400 },
      }));
      expect(pickEmojiPops(spoken).filter((pop) => pop.emoji === row.emoji)).toEqual([]);
    }
  });
});
