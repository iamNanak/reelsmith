import { describe, expect, it } from 'vitest';
import { applyRate, rateLabel } from './playback-rate.js';

function fakeVideo() {
  const video = {
    paused: true,
    playbackRate: 1,
    currentTime: 5,
    pause: () => {
      video.paused = true;
    },
    play: () => {
      video.paused = false;
      return Promise.resolve();
    },
  };
  return video;
}

describe('applyRate', () => {
  it('plays at the asked speed', () => {
    const video = fakeVideo();
    applyRate(video, 2);
    expect(video.playbackRate).toBe(2);
    expect(video.paused).toBe(false);
  });

  it('K (rate 0) pauses and puts the speed back to normal', () => {
    const video = fakeVideo();
    applyRate(video, 2);
    applyRate(video, 0);
    expect(video.paused).toBe(true);
    expect(video.playbackRate).toBe(1);
  });

  it('J (rate below 0) pauses, steps back and puts the speed back to normal', () => {
    const video = fakeVideo();
    applyRate(video, 4);
    applyRate(video, -2);
    expect(video.paused).toBe(true);
    expect(video.playbackRate).toBe(1);
    expect(video.currentTime).toBe(4);
  });
});

describe('rateLabel', () => {
  it('shows the speed only when it is not normal', () => {
    expect(rateLabel(1)).toBeUndefined();
    expect(rateLabel(2)).toBe('2×');
    expect(rateLabel(4)).toBe('4×');
    expect(rateLabel(0.5)).toBe('0.5×');
  });
});
