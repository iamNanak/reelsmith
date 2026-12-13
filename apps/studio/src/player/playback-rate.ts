// Playback speed for the J/K/L shuttle. No DOM: the video is passed in.

interface RateVideo {
  playbackRate: number;
  currentTime: number;
  pause(): void;
  play(): Promise<void>;
}

/** Rate > 0 plays at that speed; 0 (K) stops; < 0 (J) steps back. Stopping resets speed to 1×. */
export function applyRate(video: RateVideo, rate: number): void {
  if (rate > 0) {
    video.playbackRate = rate;
    void video.play().catch(() => undefined);
    return;
  }
  video.pause();
  video.playbackRate = 1;
  // Browsers cannot play backwards; J steps back a frame-burst instead.
  if (rate < 0) video.currentTime = Math.max(0, video.currentTime + rate * 0.5);
}

/** "2×" for the player bar; undefined at normal speed. */
export function rateLabel(rate: number): string | undefined {
  return rate === 1 ? undefined : `${String(rate)}×`;
}
