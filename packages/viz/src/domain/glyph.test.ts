import { describe, expect, it } from 'vitest';
import { packEmojis } from './emoji-assets.js';
import { glyphItems, glyphSlot, parseGlyph } from './glyph.js';

function messageOf(value: string): string {
  const result = glyphSlot.safeParse(value);
  if (result.success) throw new Error('expected a failure');
  return result.error.issues.map((issue) => issue.message).join('\n');
}

describe('glyphSlot', () => {
  it('reads icon:<name>', () => {
    expect(glyphSlot.parse('icon:rocket')).toEqual({ kind: 'icon', name: 'rocket' });
  });

  it('reads an emoji character, a code, and a padded one with FE0F', () => {
    const fire = { kind: 'emoji', code: '1f525' };
    expect(glyphSlot.parse('emoji:🔥')).toEqual(fire);
    expect(glyphSlot.parse('emoji:1f525')).toEqual(fire);
    expect(glyphSlot.parse(' emoji:🔥️ ')).toEqual(fire);
  });

  it('suggests the closest icon names for a near miss', () => {
    expect(messageOf('icon:Rocket')).toContain('closest: rocket');
    const far = messageOf('icon:rocket-ship');
    expect(far).toContain('find_icon');
    expect(far).toContain('closest: ');
  });

  it('rejects an emoji outside the pack', () => {
    expect(packEmojis()).not.toContain('1f984');
    expect(messageOf('emoji:🦄')).toBe(
      'emoji "🦄" is not in the emoji pack; use one list_assets lists, or an icon',
    );
  });

  it('rejects a value without a known prefix', () => {
    expect(messageOf('rocket')).toBe(
      'glyph must be "icon:<name>" (find one with find_icon) or "emoji:<emoji>"',
    );
  });

  it('rejects text over 64 characters', () => {
    expect(glyphSlot.safeParse(`icon:${'a'.repeat(64)}`).success).toBe(false);
  });
});

describe('parseGlyph', () => {
  it('returns undefined for an invalid value', () => {
    expect(parseGlyph('nope')).toBeUndefined();
    expect(parseGlyph('icon:rocket')).toEqual({ kind: 'icon', name: 'rocket' });
  });
});

describe('glyphItems', () => {
  const box = { x: 0, y: 0, width: 100, height: 60 };

  it('draws an emoji as one centred square image', () => {
    const items = glyphItems({ kind: 'emoji', code: '1f525' }, { box, color: 'text' });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: 'image',
      ref: 'emoji:1f525',
      x: 20,
      y: 0,
      width: 60,
      height: 60,
    });
  });

  it('draws an icon as path items inside the box', () => {
    const items = glyphItems({ kind: 'icon', name: 'rocket' }, { box, color: 'text' });
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((item) => item.kind === 'path')).toBe(true);
  });
});
