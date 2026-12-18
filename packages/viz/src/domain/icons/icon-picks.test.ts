import { describe, expect, it } from 'vitest';
import { EMOJI_TABLE } from '../emoji-keywords.js';
import { ICON_PICKS } from './icon-picks.js';
import { currentIconName } from './lucide-icons.js';

describe('ICON_PICKS', () => {
  it('names only current icons: they exist and are not aliases', () => {
    const notCurrent = Object.values(ICON_PICKS)
      .flat()
      .filter((name) => currentIconName(name) !== name);
    expect(notCurrent).toEqual([]);
  });

  it('keys only emoji rows that exist', () => {
    const codes = new Set(EMOJI_TABLE.map((row) => row.emoji));
    expect(Object.keys(ICON_PICKS).filter((code) => !codes.has(code))).toEqual([]);
  });
});
