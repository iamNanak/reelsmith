import { describe, expect, it } from 'vitest';
import { pictureItems, pictureSlot } from './picture.js';

const BOX = { x: 0, y: 0, width: 100, height: 50 };

describe('pictureSlot', () => {
  it('reads a file path', () => {
    expect(pictureSlot.parse('/u/a/cup.png')).toEqual({ kind: 'file', path: '/u/a/cup.png' });
  });

  it('reads an icon and an emoji', () => {
    expect(pictureSlot.parse('icon:rocket')).toEqual({ kind: 'icon', name: 'rocket' });
    expect(pictureSlot.parse('emoji:🔥')).toEqual({ kind: 'emoji', code: '1f525' });
  });

  it('rejects other files with one message naming all three forms', () => {
    const result = pictureSlot.safeParse('cup.gif');
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(
      'picture must be a .png, .jpg or .webp file path, "icon:<name>" (find_icon) or "emoji:<emoji>"',
    );
  });

  it('keeps the glyph error for a bad icon name', () => {
    const result = pictureSlot.safeParse('icon:nope-not-an-icon');
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain('no Lucide icon');
  });
});

describe('pictureItems', () => {
  it('draws a file as one contained image', () => {
    const items = pictureItems({ kind: 'file', path: '/u/a/cup.png' }, { box: BOX, color: 'text' });
    expect(items).toEqual([{ kind: 'image', ref: '/u/a/cup.png', ...BOX, fit: 'contain' }]);
  });

  it('draws a glyph like glyphItems', () => {
    const items = pictureItems({ kind: 'icon', name: 'rocket' }, { box: BOX, color: 'text' });
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((item) => item.kind === 'path')).toBe(true);
  });
});
