import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { Analysis, Timeline } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openSourceFrames } from '../../src/application/open-source-frames.js';
import type { SourceWarning } from '../../src/domain/source-warnings.js';
import { ffmpegPresent, ffmpegSync, makeTempDir } from './ffmpeg-env.js';
import { analysisFor, deps, squareClip } from './square-clips.js';

/*
 * A clip whose audio runs 1 s past its video (2 s of video, 3 s of audio), with a cut that
 * keeps the tail (1.0–3.0 s = source frames 30–89). The video has 60 frames, so output
 * frames 30–59 hold the last picture. The mask (one frame per VIDEO frame, 0003) is right.
 */

const tail: Timeline = {
  durationMs: 2000,
  segments: [{ sourceStartMs: 1000, sourceEndMs: 3000, outputStartMs: 0 }],
  words: [],
};

interface Run {
  readonly warnings: SourceWarning[];
  readonly hashes: string[];
}

async function run(analysis: Analysis, maskPath?: string): Promise<Run> {
  const warnings: SourceWarning[] = [];
  const opened = openSourceFrames(deps(), {
    analysis,
    timeline: tail,
    ...(maskPath === undefined ? {} : { maskPath }),
    onWarning: (w) => warnings.push(w),
  });
  if (!opened.ok) throw new Error(opened.error.message);
  const hashes: string[] = [];
  for await (const frame of opened.value.frames()) {
    hashes.push(createHash('sha1').update(frame.data).digest('hex'));
  }
  return { warnings, hashes };
}

const VP9 = ['-c:v', 'libvpx-vp9', '-b:v', '300k', '-deadline', 'realtime', '-cpu-used', '8'];

describe.skipIf(!ffmpegPresent)('openSourceFrames when the audio outlasts the video', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;
  const clips: Record<string, Analysis> = {};
  const maskWith = (frames: number): string => {
    const path = join(temp.dir, `mask-${String(frames)}.mkv`);
    const source = squareClip('480x270', 'gray');
    ffmpegSync(['-f', 'lavfi', '-i', source, '-frames:v', String(frames), '-c:v', 'ffv1', path]);
    return path;
  };
  const make = (name: string, codecs: readonly string[]): Analysis => {
    const path = join(temp.dir, name);
    const video = squareClip('640x360', 'yuv420p');
    ffmpegSync(['-f', 'lavfi', '-i', video, '-f', 'lavfi', '-i', 'sine=d=3', ...codecs, path]);
    const base = analysisFor(path);
    return { ...base, media: { ...base.media, durationMs: 3000, hasAudio: true } };
  };

  beforeAll(async () => {
    temp = await makeTempDir();
    // MKV: the video length comes from the stream's DURATION tag.
    clips.mkv = make('tail.mkv', ['-c:v', 'ffv1', '-c:a', 'pcm_s16le']);
    // Live WebM: no stream duration, no nb_frames, so encode counts the video packets.
    clips.webm = make('tail.webm', [...VP9, '-c:a', 'libopus', '-live', '1']);
  });

  afterAll(async () => {
    await temp.cleanup();
  });

  it.each(['mkv', 'webm'])(
    '%s without a mask: every kept frame comes, the last picture held',
    async (kind) => {
      const result = await run(clips[kind] as Analysis);
      expect(result.warnings).toEqual([]);
      expect(result.hashes).toHaveLength(60);
      const held = result.hashes.slice(29);
      expect(new Set(held).size).toBe(1);
      expect(result.hashes[28]).not.toBe(result.hashes[29]);
    },
  );

  it.each(['mkv', 'webm'])('%s with a full-length mask: no MASK_SHORT', async (kind) => {
    const result = await run(clips[kind] as Analysis, maskWith(60));
    expect(result.warnings).toEqual([]);
    expect(result.hashes).toHaveLength(60);
  });

  it('still warns MASK_SHORT when the mask misses real video frames', async () => {
    const result = await run(clips.mkv as Analysis, maskWith(40));
    expect(result.warnings.map((w) => w.code)).toEqual(['MASK_SHORT']);
    expect(result.warnings[0]?.message).toMatch(/20 frames/);
    expect(result.hashes).toHaveLength(60);
  });
});
