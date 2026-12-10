import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  EMOJI_IN_MS,
  EMOJI_POP_MS,
  emojiPopFrame,
  emojiPopRange,
  emojiSpot,
  popMotion,
  type EmojiFrameRequest,
} from './emoji-pop.js';

const size = canvasSize('9:16');
const pop = { word: 4, atMs: 2000, emoji: '1f525' };
const captionBox = { x: 130, y: 1300, width: 820, height: 200 };
const request = (atMs: number, extra: Partial<EmojiFrameRequest> = {}): EmojiFrameRequest => ({
  pop,
  atMs,
  size,
  captionBox,
  ...extra,
});

describe('popMotion', () => {
  it('pops in past full size, settles at 1, then fades out', () => {
    const peak = Math.max(
      ...[60, 90, 120, 150, 180].map((ms) => popMotion(ms, EMOJI_POP_MS).scale),
    );
    expect(peak).toBeGreaterThan(1.05);
    expect(popMotion(0, EMOJI_POP_MS).scale).toBeCloseTo(0.3, 6);
    expect(popMotion(EMOJI_IN_MS, EMOJI_POP_MS)).toEqual({ scale: 1, opacity: 1 });
    expect(popMotion(700, EMOJI_POP_MS)).toEqual({ scale: 1, opacity: 1 });
    expect(popMotion(EMOJI_POP_MS - 1, EMOJI_POP_MS).opacity).toBeLessThan(0.05);
  });
});

describe('emojiPopFrame', () => {
  it('draws one emoji image above the captions while it is on', () => {
    expect(emojiPopFrame(request(1999)).items).toEqual([]);
    expect(emojiPopFrame(request(2000 + EMOJI_POP_MS)).items).toEqual([]);
    const [item] = emojiPopFrame(request(2700)).items;
    expect(item).toMatchObject({ kind: 'image', ref: 'emoji:1f525', opacity: 1 });
    if (item?.kind !== 'image') throw new Error('expected an image');
    expect(item.y + item.height).toBeLessThan(captionBox.y);
    expect(item.x + item.width / 2).toBeCloseTo(size.width / 2, 0);
  });

  it('ends early when the next pop comes', () => {
    expect(emojiPopRange(pop, 2600)).toEqual({ startMs: 2000, endMs: 2600 });
    expect(emojiPopFrame(request(2650, { exitByMs: 2600 })).items).toEqual([]);
  });

  it('moves aside when the face is above the captions centre, and gives up when every spot is on it', () => {
    const centre = emojiSpot(request(2700));
    const faceBox = { x: 440, y: 1050, width: 200, height: 220 };
    const moved = emojiSpot(request(2700, { faceBox }));
    expect(moved).toBeDefined();
    expect(moved?.x).not.toBe(centre?.x);
    const wide = { x: 0, y: 900, width: 1080, height: 400 };
    expect(emojiPopFrame(request(2700, { faceBox: wide }))).toEqual({ items: [], noRoom: true });
  });

  it('tries the safe edges when the head reaches down to the captions', () => {
    const faceBox = { x: 248, y: 560, width: 591, height: 528 };
    const captions = { x: 101, y: 1249, width: 878, height: 260 };
    const edge = emojiSpot(request(2700, { faceBox, captionBox: captions }));
    expect(edge).toBeDefined();
    expect((edge?.x ?? 0) + (edge?.width ?? 0)).toBeLessThan(faceBox.x);
    expect((edge?.y ?? 0) + (edge?.height ?? 0)).toBeLessThan(captions.y);
  });

  it('sits in the lower third without captions', () => {
    const spot = emojiSpot({ pop, atMs: 2700, size });
    expect(spot?.y).toBe(Math.round(size.height * 0.62));
  });
});
