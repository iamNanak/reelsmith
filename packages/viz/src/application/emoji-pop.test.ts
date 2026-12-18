import { canvasSize } from '@reelsmith/schema';
import { captionGapPx, safeBox } from '../domain/safe-area.js';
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

  it('goes beside the head when close framing leaves no spot above the captions', () => {
    // A head box (from the face track) that blocks every spot above the captions.
    const faceBox = { x: 220, y: 450, width: 570, height: 700 };
    const captions = { x: 101, y: 1249, width: 878, height: 260 };
    const spot = emojiSpot(request(2700, { faceBox, captionBox: captions }));
    expect(spot).toBeDefined();
    if (spot === undefined) return;
    expect(spot.x).toBeGreaterThanOrEqual(faceBox.x + faceBox.width);
    expect(spot.x + spot.width).toBeLessThanOrEqual(safeBox(size).x + safeBox(size).width);
    expect(spot.y + spot.height).toBeLessThan(captions.y);
    expect(spot.width).toBeGreaterThanOrEqual(108);
    const [item] = emojiPopFrame(request(2700, { faceBox, captionBox: captions })).items;
    expect(item).toMatchObject({ kind: 'image', width: spot.width });
  });

  it('goes over the shoulders below the face, centred on it, when the head fills the width', () => {
    const faceBox = { x: 80, y: 400, width: 860, height: 650 };
    const captions = { x: 101, y: 1249, width: 878, height: 260 };
    const spot = emojiSpot(request(2700, { faceBox, captionBox: captions }));
    expect(spot).toBeDefined();
    if (spot === undefined) return;
    expect(spot.y).toBeGreaterThanOrEqual(faceBox.y + faceBox.height);
    expect(spot.y + spot.height).toBeLessThan(captions.y);
    expect(spot.x + spot.width / 2).toBeCloseTo(faceBox.x + faceBox.width / 2, -1);
  });

  it('with a close-framed face track, sits beside the face itself, clear of eyes and mouth', () => {
    // Boxes from the avatar proof's face track at word 8: the head box spans the whole width.
    const faceBox = { x: 0, y: 402, width: 1025, height: 916 };
    const faceCore = { x: 228, y: 624, width: 569, height: 555 };
    const captions = { x: 101, y: 1249, width: 878, height: 260 };
    const req = request(2700, { faceBox, faceCore, captionBox: captions });
    expect(emojiSpot(request(2700, { faceBox, captionBox: captions }))).toBeUndefined();
    const spot = emojiSpot(req);
    expect(spot).toBeDefined();
    if (spot === undefined) return;
    expect(spot.x + spot.width).toBeLessThanOrEqual(faceCore.x);
    expect(spot.y + spot.height).toBeLessThan(captions.y);
    expect(spot.width).toBeGreaterThanOrEqual(140);
  });

  it('gives up when no room by the head is a tenth of the frame', () => {
    const faceBox = { x: 120, y: 400, width: 840, height: 760 };
    const captions = { x: 101, y: 1249, width: 878, height: 260 };
    expect(emojiPopFrame(request(2700, { faceBox, captionBox: captions }))).toEqual({
      items: [],
      noRoom: true,
    });
  });

  it('sits in the lower third without captions', () => {
    const spot = emojiSpot({ pop, atMs: 2700, size });
    expect(spot?.y).toBe(Math.round(size.height * 0.62));
  });
});

describe('emojiSpot beside the caption line', () => {
  const safe = safeBox(size);
  const line = { x: 300, y: 1400, width: 400, height: 120 };
  const gap = Math.round(0.25 * line.height);

  it('beside: right of the line when room', () => {
    expect(emojiSpot(request(2700, { beside: line }))).toEqual({
      x: line.x + line.width + gap,
      y: line.y,
      width: line.height,
      height: line.height,
    });
  });

  it('beside: left when the line touches the right edge', () => {
    const right = { ...line, x: safe.x + safe.width - line.width };
    expect(emojiSpot(request(2700, { beside: right }))).toEqual({
      x: right.x - gap - line.height,
      y: line.y,
      width: line.height,
      height: line.height,
    });
  });

  it('beside: neither side → the above-captions spot', () => {
    const full = { ...line, x: safe.x, width: safe.width };
    expect(emojiSpot(request(2700, { beside: full }))).toEqual(emojiSpot(request(2700)));
  });

  it('beside: a side on the face core is skipped', () => {
    const faceCore = { x: line.x + line.width, y: line.y - 50, width: 200, height: 300 };
    const spot = emojiSpot(request(2700, { beside: line, faceCore }));
    expect(spot?.x).toBe(line.x - gap - line.height);
  });

  it('beside: no beside → unchanged spots', () => {
    expect(emojiSpot(request(2700))).toEqual({
      x: Math.round(size.width / 2 - 81),
      y: captionBox.y - Math.round(captionGapPx(size) * 0.5) - 162,
      width: 162,
      height: 162,
    });
  });
});
