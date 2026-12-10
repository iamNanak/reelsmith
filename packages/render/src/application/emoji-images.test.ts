import { describe, expect, it } from 'vitest';
import { emojiPassInput } from './emoji-images.js';

const frames = () => ({ items: [] });
const scheduled = [
  { pop: { word: 1, atMs: 1000, emoji: '1f525' } },
  { pop: { word: 2, atMs: 7000, emoji: '2764' } },
];
const image = { width: 1, height: 1, data: new Uint8Array(4) };

describe('emojiPassInput', () => {
  it('keeps only pops it has images for and names the rest once', async () => {
    const emojiImages = {
      load: (codes: readonly string[]) =>
        Promise.resolve({
          images: { image: (ref: string) => (ref === 'emoji:1f525' ? image : undefined) },
          missing: codes.filter((code) => code !== '1f525'),
        }),
    };
    const input = await emojiPassInput({ emojiFrames: frames, emojiImages }, scheduled);
    expect(input.emojis?.scheduled.map((item) => item.pop.word)).toEqual([1]);
    expect(input.issues.map((i) => [i.code, i.message])).toEqual([
      ['EMOJI_PACK_MISSING', 'Emoji images were not found, so these pops were skipped: 2764.'],
    ]);
    expect(input.issues[0]?.hint).toContain('emoji:noto');
  });

  it('draws nothing and warns without an image source, and is quiet with no pops', async () => {
    expect((await emojiPassInput({ emojiFrames: frames }, scheduled)).emojis).toBeUndefined();
    expect(await emojiPassInput({ emojiFrames: frames }, [])).toEqual({ issues: [] });
  });
});
