import { describe, expect, it } from 'vitest';
import { findIcons } from './find-icons.js';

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
    expect(findIcons('zzqqx')).toEqual({ icons: [], emojis: [] });
  });

  it('respects the limit and keeps five tags at most', () => {
    const { icons } = findIcons('money', 2);
    expect(icons.length).toBeLessThanOrEqual(2);
    expect(findIcons('money').icons.every((i) => i.tags.length <= 5)).toBe(true);
  });
});
