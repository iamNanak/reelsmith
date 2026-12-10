import { ok, type Timeline } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { sourceToFrameAt } from '../domain/camera-view.js';
import { setUpEmojis } from './emoji-setup.js';

const frame = { width: 1080, height: 1920 };
const word = (i: number, startMs: number) => ({
  i,
  text: 'w',
  emphasis: false,
  source: { startMs, endMs: startMs + 300 },
  output: { startMs, endMs: startMs + 300 },
});
const timeline: Timeline = {
  durationMs: 20_000,
  segments: [{ sourceStartMs: 0, sourceEndMs: 20_000, outputStartMs: 0 }],
  words: [word(1, 1000), word(5, 6000), word(9, 12_000)],
};
const track = {
  version: 1,
  samples: Array.from({ length: 40 }, (_, i) => ({
    atMs: i * 500,
    box: { x: 0.35, y: 0.2, w: 0.3, h: 0.2 },
  })),
};

const base = {
  timeline,
  hidden: [],
  frame,
  toFrame: sourceToFrameAt({ source: frame, frame }),
};

describe('setUpEmojis', () => {
  it('drops pops on cut words or while captions hide, and chains exits', async () => {
    const setup = await setUpEmojis({
      ...base,
      pops: [
        { word: 9, atMs: 12_000, emoji: '2764' },
        { word: 1, atMs: 1000, emoji: '1f525' },
        { word: 2, atMs: 3000, emoji: '1f525' },
        { word: 5, atMs: 6000, emoji: '1f4b0' },
      ],
      hidden: [{ startMs: 0, endMs: 2000 }],
      faceTracks: { read: () => Promise.resolve(ok(track)) },
      faceTrackPath: '/w/face-track.json',
    });
    expect(setup.emojis.map((e) => [e.pop.word, e.exitByMs])).toEqual([
      [5, 12_000],
      [9, undefined],
    ]);
    expect(setup.emojis[0]?.faceBox?.y).toBeLessThan(800);
    const { faceBox, faceCore } = setup.emojis[0] ?? {};
    expect(faceCore?.y).toBeGreaterThan(faceBox?.y ?? 0);
    expect(faceCore?.width).toBeLessThan(faceBox?.width ?? 0);
    expect(setup.issues).toEqual([]);
  });

  it('warns once and keeps the pops without a face track', async () => {
    const setup = await setUpEmojis({
      ...base,
      pops: [{ word: 1, atMs: 1000, emoji: '1f525' }],
      faceTracks: { read: () => Promise.resolve(ok({})) },
    });
    expect(setup.emojis).toHaveLength(1);
    expect(setup.emojis[0]?.faceBox).toBeUndefined();
    expect(setup.issues.map((i) => i.code)).toEqual(['EMOJI_FACE_UNKNOWN']);
  });
});
