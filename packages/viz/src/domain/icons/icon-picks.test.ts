import { describe, expect, it } from 'vitest';
import { EMOJI_TABLE } from '../emoji-keywords.js';
import { ICON_PICKS } from './icon-picks.js';
import { hasIcon } from './lucide-icons.js';

describe('ICON_PICKS', () => {
  it('names only icons that exist', () => {
    const missing = Object.values(ICON_PICKS)
      .flat()
      .filter((name) => !hasIcon(name));
    expect(missing).toEqual([]);
  });

  it('keys only emoji rows that exist', () => {
    const codes = new Set(EMOJI_TABLE.map((row) => row.emoji));
    expect(Object.keys(ICON_PICKS).filter((code) => !codes.has(code))).toEqual([]);
  });
});
