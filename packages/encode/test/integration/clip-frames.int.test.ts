import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFfprobeSourceProbe } from '../../src/adapters/ffprobe-source-probe.adapter.js';
import { inspectClip } from '../../src/application/inspect-clip.js';
import { openClipFrames, type ClipFramesDeps } from '../../src/application/open-clip-frames.js';
import { ffmpegPresent, ffmpegSync, makeTempDir, toolDeps } from './ffmpeg-env.js';

function deps(): ClipFramesDeps {
  const tools = toolDeps();
  return { ...tools, probe: createFfprobeSourceProbe(tools) };
}

const RATE = { num: 10, den: 1 };
const BOX = { width: 64, height: 36 };

/** Frame N of the numbered clip has luma 16 + 6N: its full-range grey names it. */
function frameNumber(data: Uint8Array | undefined): number {
  const red = data?.[Math.floor(data.length / 8) * 4] ?? -1;
  return Math.round((red * 219) / 255 / 6);
}

describe.skipIf(!ffmpegPresent)('clip frames (real ffmpeg)', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;
  let numbered: string;
  let lively: string;

  beforeAll(async () => {
    temp = await makeTempDir();
    numbered = join(temp.dir, 'numbered.mkv');
    // 3 s at 10 fps, wide, with a sine track that must never be read.
    ffmpegSync([
      ...['-f', 'lavfi', '-i', 'color=c=black:s=320x180:r=10:d=3,format=yuv420p'],
      ...['-f', 'lavfi', '-i', 'sine=f=440:d=3'],
      ...['-vf', "geq=lum='16+6*N':cb=128:cr=128", '-g', '7', '-c:v', 'ffv1', '-c:a', 'flac'],
      numbered,
    ]);
    lively = join(temp.dir, 'lively.mkv');
    // 6 s: flat grey except noise from 3 s to 4.5 s.
    ffmpegSync([
      ...['-f', 'lavfi', '-i', 'color=c=gray:s=64x36:r=10:d=6,format=yuv420p'],
      ...['-vf', "geq=lum='if(between(T,3,4.5),random(1)*255,128)':cb=128:cr=128"],
      ...['-c:v', 'ffv1', lively],
    ]);
  });

  afterAll(async () => {
    await temp.cleanup();
  });

  it('hands over the frame at each clip time, reading forward', async () => {
    const clips = openClipFrames(deps());
    const seen: number[] = [];
    for (const frameMs of [0, 100, 200, 1000, 2500]) {
      const request = { ref: numbered, frameMs, ...BOX };
      await clips.load([request], RATE);
      const frame = clips.frame(request);
      expect(frame?.width).toBe(64);
      expect(frame?.data).toHaveLength(64 * 36 * 4);
      seen.push(frameNumber(frame?.data));
    }
    expect(seen).toEqual([0, 1, 2, 10, 25]);
    await clips.close();
  });

  it('seeks again when the render goes back, and holds the last frame past the end', async () => {
    const clips = openClipFrames(deps());
    const at = async (frameMs: number) => {
      const request = { ref: numbered, frameMs, ...BOX };
      await clips.load([request], RATE);
      return frameNumber(clips.frame(request)?.data);
    };
    expect(await at(2000)).toBe(20);
    expect(await at(500)).toBe(5);
    expect(await at(2900)).toBe(29);
    expect(await at(3400)).toBe(29);
    expect(await at(9000)).toBe(29);
    await clips.close();
  });

  it('stops a clip that leaves the screen, and knows nothing of an unreadable one', async () => {
    const clips = openClipFrames(deps());
    const request = { ref: numbered, frameMs: 0, ...BOX };
    await clips.load([request], RATE);
    expect(clips.frame(request)).toBeDefined();
    await clips.load([], RATE);
    expect(clips.frame(request)).toBeUndefined();
    const missing = { ref: join(temp.dir, 'nope.mp4'), frameMs: 0, ...BOX };
    await clips.load([missing], RATE);
    expect(clips.frame(missing)).toBeUndefined();
    await clips.close();
  });

  it('finds the liveliest stretch of a clip and its shape', async () => {
    const info = await inspectClip(deps(), { path: lively, spanMs: 1500 });
    if (!info.ok) throw new Error(info.error.message);
    expect(info.value).toMatchObject({ width: 64, height: 36 });
    expect(Math.abs(info.value.durationMs - 6000)).toBeLessThanOrEqual(100);
    expect(Math.abs(info.value.startMs - 3000)).toBeLessThanOrEqual(250);
    const short = await inspectClip(deps(), { path: numbered, spanMs: 4000 });
    expect(short.ok && short.value.startMs).toBe(0);
  });
});
