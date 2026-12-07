// Behaviour every ReelProbe / SceneScorer / FrameSampler / AudioDecoder must show. Run against
// the fakes (unit) and the FFmpeg adapters (integration).
import { expect, it } from 'vitest';
import type { FakeReelMedia } from '../../src/adapters/fake-reel-media.adapter.js';

export interface ReelPaths {
  /** A readable reel with video and audio. */
  readonly good: string;
  /** A readable file with audio and no video. */
  readonly audioOnly: string;
  /** A path that does not exist. */
  readonly missing: string;
}

export function reelMediaContract(make: () => FakeReelMedia, paths: ReelPaths): void {
  it('probes a reel into duration and streams', async () => {
    const facts = await make().probe.probe({ path: paths.good });
    expect(facts.ok && facts.value.durationMs).toBeGreaterThan(0);
    expect(facts.ok && facts.value.hasVideo && facts.value.hasAudio).toBe(true);
  });

  it('reports an audio-only file as having no video', async () => {
    const facts = await make().probe.probe({ path: paths.audioOnly });
    expect(facts.ok && facts.value.hasVideo).toBe(false);
  });

  it('scores frames in time order, each 0–1', async () => {
    const scores = await make().scenes.score({ path: paths.good });
    if (!scores.ok) throw new Error(scores.error.message);
    expect(scores.value.length).toBeGreaterThan(1);
    const times = scores.value.map((score) => score.atMs);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(scores.value.every((score) => score.score >= 0 && score.score <= 1)).toBe(true);
  });

  it('samples whole grey frames', async () => {
    const request = { path: paths.good, everyMs: 500, width: 54, height: 96 };
    const frames = await make().frames.sample(request);
    if (!frames.ok) throw new Error(frames.error.message);
    expect(frames.value.length).toBeGreaterThan(0);
    for (const frame of frames.value) {
      expect(frame.pixels.length).toBe(frame.width * frame.height);
    }
  });

  it('decodes audio as mono float PCM at the asked rate', async () => {
    const pcm = await make().audio.decode({ path: paths.good, sampleRate: 8000, maxMs: 1000 });
    if (!pcm.ok) throw new Error(pcm.error.message);
    expect(pcm.value.sampleRate).toBe(8000);
    expect(pcm.value.samples.length).toBeGreaterThan(0);
    expect(pcm.value.samples.length).toBeLessThanOrEqual(8000);
  });

  missingFileContract(make, paths);
}

function missingFileContract(make: () => FakeReelMedia, paths: ReelPaths): void {
  it.each(['probe', 'scenes', 'frames', 'audio'] as const)(
    '%s reports a missing file as CLIP_NOT_FOUND',
    async (port) => {
      const media = make();
      const path = paths.missing;
      const calls = {
        probe: () => media.probe.probe({ path }),
        scenes: () => media.scenes.score({ path }),
        frames: () => media.frames.sample({ path, everyMs: 500, width: 8, height: 8 }),
        audio: () => media.audio.decode({ path, sampleRate: 8000, maxMs: 1000 }),
      };
      const result = await calls[port]();
      expect(!result.ok && result.error.code).toBe('CLIP_NOT_FOUND');
    },
  );
}
