// The fakes must honour the same contract as the FFmpeg adapters.
import { describe, expect, it } from 'vitest';
import {
  createFakeCaptionText,
  createFakeReelMedia,
} from '../../src/adapters/fake-reel-media.adapter.js';
import { createUnavailableCaptionText } from '../../src/adapters/unavailable-caption-text.adapter.js';
import { clickTrack, sceneScores } from '../synthetic.js';
import { reelMediaContract } from './reel-media.contract.js';

const media = () =>
  createFakeReelMedia({
    '/reels/good.mp4': {
      facts: { durationMs: 4000, hasVideo: true, hasAudio: true },
      scores: sceneScores({ seconds: 4, fps: 30 }),
      frames: [{ width: 54, height: 96, pixels: new Uint8Array(54 * 96) }],
      pcm: clickTrack({ bpm: 120, seconds: 1, sampleRate: 8000 }),
    },
    '/reels/voice.m4a': { facts: { durationMs: 4000, hasVideo: false, hasAudio: true } },
  });

describe('fake reel media', () => {
  reelMediaContract(media, {
    good: '/reels/good.mp4',
    audioOnly: '/reels/voice.m4a',
    missing: '/reels/missing.mp4',
  });
});

describe('caption text readers', () => {
  it('the default reader is unavailable, with a reason', async () => {
    const reading = await createUnavailableCaptionText().read({ path: '/a.mp4', atMs: [0] });
    expect(reading.kind).toBe('unavailable');
    expect(reading.kind === 'unavailable' && reading.reason).toMatch(/OCR/);
  });

  it('the fake reader returns its lines', async () => {
    const lines = [{ text: 'HELLO', yFraction: 0.7 }];
    const reading = await createFakeCaptionText(lines).read({ path: '/a.mp4', atMs: [0] });
    expect(reading).toEqual({ kind: 'read', lines });
  });
});
