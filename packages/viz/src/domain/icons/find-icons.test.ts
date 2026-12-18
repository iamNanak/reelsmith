import { describe, expect, it } from 'vitest';
import { findIcons } from './find-icons.js';
import { currentIconName } from './lucide-icons.js';

describe('findIcons', () => {
  it('puts the icon named like the query first', () => {
    expect(findIcons('rocket').icons[0]?.name).toBe('rocket');
    expect(findIcons('rocket').icons[0]?.glyph).toBe('icon:rocket');
  });

  it('finds money icons by name or tag', () => {
    const { icons } = findIcons('money');
    expect(icons.length).toBeGreaterThan(0);
    const top = icons[0];
    expect(top?.name.includes('money') || top?.tags.includes('money')).toBe(true);
  });

  it('expands a Hinglish word through the emoji table', () => {
    const found = findIcons('paisa');
    expect(found.icons.length).toBeGreaterThan(0);
    expect(found.emojis).toContain('emoji:💰');
  });

  it('covers both ideas of a short phrase', () => {
    const names = findIcons('time is money').icons;
    expect(names.some((i) => i.name.includes('clock') || i.tags.includes('time'))).toBe(true);
    expect(names.some((i) => i.name.includes('money') || i.tags.includes('money'))).toBe(true);
  });

  it('returns nothing for nonsense', () => {
    expect(findIcons('a b')).toEqual({ icons: [], emojis: [] });
    expect(findIcons('zzqqx')).toEqual({ icons: [], emojis: [] });
  });

  it('respects the limit and keeps five tags at most', () => {
    const { icons } = findIcons('money', 2);
    expect(icons.length).toBeLessThanOrEqual(2);
    expect(findIcons('money').icons.every((i) => i.tags.length <= 5)).toBe(true);
  });

  it('puts the obvious icon in the top 3 for money words', () => {
    for (const query of ['money', 'paisa', 'profit']) {
      const top = findIcons(query)
        .icons.slice(0, 3)
        .map((i) => i.name);
      expect(top, query).toContain('indian-rupee');
    }
  });

  it('finds trophy for success and win, and trending-up for growth', () => {
    expect(names('success')).toContain('trophy');
    expect(names('win')).toContain('trophy');
    expect(names('growth')).toContain('trending-up');
  });

  it('puts triangle-exclamation-point first for warning', () => {
    expect(names('warning')[0]).toBe('triangle-exclamation-point');
  });

  it('does not wander into unrelated icons for sad', () => {
    const sad = names('sad');
    expect(sad).toContain('face-slightly-frowning');
    expect(sad).not.toContain('gem');
    expect(sad).not.toContain('gpu');
  });

  it('returns current names, never an alias', () => {
    for (const query of ['home', 'warning', 'smile', 'bike', 'music', 'filter', 'edit', 'sad']) {
      for (const { name, glyph } of findIcons(query, 20).icons) {
        expect(currentIconName(name), query).toBe(name);
        expect(glyph).toBe(`icon:${name}`);
      }
    }
    expect(names('home')[0]).toBe('house');
  });

  it('puts indian-rupee first for rupee', () => {
    expect(names('rupee')[0]).toBe('indian-rupee');
  });

  it('never returns two names for the same shape', () => {
    for (const query of ['home', 'warning', 'check', 'money']) {
      const ids = findIcons(query, 20).icons.map((i) => currentIconName(i.name));
      expect(new Set(ids).size, query).toBe(ids.length);
    }
  });
});

function names(query: string): string[] {
  return findIcons(query).icons.map((i) => i.name);
}
