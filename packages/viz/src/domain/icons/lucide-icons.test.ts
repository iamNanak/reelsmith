import { describe, expect, it } from 'vitest';
import tagIndex from './lucide-tags.json' with { type: 'json' };
import { hasIcon, iconNames, iconNode, currentIconName, iconTags } from './lucide-icons.js';

describe('lucide icons', () => {
  it('lists well over 1500 icons, sorted', () => {
    const names = iconNames();
    expect(names.length).toBeGreaterThan(1500);
    expect([...names].sort()).toEqual(names);
  });

  it('knows kebab names, including ones with single letters and digits', () => {
    expect(hasIcon('rocket')).toBe(true);
    expect(hasIcon('a-arrow-down')).toBe(true);
    expect(hasIcon('dice-1')).toBe(true);
  });

  it('knows icons that are missing from the tag index, with no tags', () => {
    expect(hasIcon('smile')).toBe(true);
    expect(hasIcon('triangle-alert')).toBe(true);
    expect(hasIcon('frown')).toBe(true);
  });

  it('gives an alias the same shape id and tags as its icon', () => {
    expect(currentIconName('home')).toBe('house');
    expect(currentIconName('house')).toBe('house');
    expect(iconTags('home')).toEqual(iconTags('house'));
  });

  it('does not accept the PascalCase key or an unknown name', () => {
    expect(hasIcon('Rocket')).toBe(false);
    expect(hasIcon('nope')).toBe(false);
    expect(iconNode('Rocket')).toBeUndefined();
  });

  it('returns search tags, empty for an unknown name', () => {
    expect(iconTags('rocket')).toContain('launch');
    expect(iconTags('nope')).toEqual([]);
  });

  it('has a shape for every listed name', () => {
    for (const name of iconNames()) expect(iconNode(name), name).toBeDefined();
  });

  it('finds a shape for all but under 1% of the tag index', () => {
    const all = Object.keys(tagIndex);
    const missing = all.filter((name) => iconNode(name) === undefined);
    if (missing.length > 0) console.info(`Lucide tag names without a shape: ${missing.join(', ')}`);
    expect(missing.length).toBeLessThan(all.length * 0.01);
  });
});
