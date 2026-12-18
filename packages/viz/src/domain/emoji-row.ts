/**
 * One row of the emoji table, and the helpers that build rows. Emojis are Unicode code points
 * in the Noto Emoji file naming (`1f525` → `emoji_u1f525.png`).
 */
export interface EmojiRow {
  /** Code point(s), lowercase hex joined by `_`, no FE0F. */
  readonly emoji: string;
  /** Unicode short name, for people reading the table. */
  readonly name: string;
  readonly strong: boolean;
  /** Trigger words; empty for a glyph-only row (in the pack, never auto-popped). */
  readonly words: readonly string[];
}

/** A topic word's row. */
export function row(emoji: string, name: string, words: string): EmojiRow {
  return { emoji, name, strong: false, words: words.split(' ') };
}

/** An emotional peak's row: wins over topic rows nearby. */
export function peak(emoji: string, name: string, words: string): EmojiRow {
  return { ...row(emoji, name, words), strong: true };
}

/** A row with no trigger words: an agent can use it as a glyph, speech never pops it. */
export function glyphOnly(emoji: string, name: string): EmojiRow {
  return { emoji, name, strong: false, words: [] };
}
