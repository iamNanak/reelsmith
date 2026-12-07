import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFfprobeSourceProbe } from '../../src/adapters/ffprobe-source-probe.adapter.js';
import { createNodeProcessRunner } from '@reelsmith/platform';
import { checkToolchain } from '../../src/application/check-toolchain.js';
import {
  AUDIO_ENCODER_PREFERENCE,
  REQUIRED_FILTERS,
  VIDEO_ENCODER_PREFERENCE,
} from '../../src/domain/toolchain.js';
import { ffmpegPresent, ffmpegSync, makeTempDir, os, toolDeps } from './ffmpeg-env.js';

describe.skipIf(!ffmpegPresent)('checkToolchain (real ffmpeg)', () => {
  it("finds this OS's encoders (VideoToolbox, Media Foundation or OpenH264) and every filter", async () => {
    const result = await checkToolchain(toolDeps());
    expect(result.ok ? result.value : result.error).toMatchObject({ filters: REQUIRED_FILTERS });
    if (!result.ok) return;
    expect(VIDEO_ENCODER_PREFERENCE[os]).toContain(result.value.videoEncoder);
    expect(result.value.audioEncoder).toBe(AUDIO_ENCODER_PREFERENCE[os][0]);
    // Shown in CI logs: which encoder this OS ended up with.
    console.info(
      `checkToolchain on ${os}: ${result.value.videoEncoder} + ${result.value.audioEncoder}`,
    );
    if (os === 'darwin') expect(result.value.videoEncoder).toBe('h264_videotoolbox');
    expect(result.value.ffmpegVersion).not.toBe('unknown');
  });

  it('reports TOOL_MISSING when ffmpeg is not where we were told', async () => {
    const deps = { ...toolDeps(), ffmpegPath: '/nonexistent/ffmpeg' };
    const result = await checkToolchain(deps);
    expect(result.ok ? undefined : result.error.code).toBe('TOOL_MISSING');
  });

  it('reports ABORTED when cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await checkToolchain(toolDeps(), controller.signal);
    expect(result.ok ? undefined : result.error.code).toBe('ABORTED');
  });
});

/** A VP9 encode; on a busy machine (whole integration suite in parallel) it passes 10 s. */
const FIXTURE_TIMEOUT_MS = 60_000;

describe.skipIf(!ffmpegPresent)('ffprobe SourceProbe (real ffprobe)', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;
  let clip: string;

  beforeAll(async () => {
    temp = await makeTempDir();
    // Spaces and non-ASCII in the name: arguments go as an array, never through a shell.
    clip = join(temp.dir, 'clip é 日本.webm');
    ffmpegSync([
      ...['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=359/12:d=2'],
      ...['-f', 'lavfi', '-i', 'sine=f=440:r=44100:d=2'],
      ...['-c:v', 'libvpx-vp9', '-b:v', '300k', '-c:a', 'libopus', '-shortest', clip],
    ]);
  }, FIXTURE_TIMEOUT_MS);

  afterAll(async () => {
    await temp.cleanup();
  });

  it('describes a webm with odd frame rate and Opus audio', async () => {
    const result = await createFfprobeSourceProbe(toolDeps()).probe(clip);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { video, audio, durationMs } = result.value;
    expect(video).toMatchObject({ codec: 'vp9', width: 640, height: 360, rotation: 0 });
    expect(video?.avgFrameRate).toEqual({ num: 359, den: 12 });
    expect(audio).toMatchObject({ codec: 'opus', sampleRate: 48000 });
    expect(durationMs).toBeGreaterThan(1900);
    expect(durationMs).toBeLessThan(2100);
  });

  it('reports CLIP_NOT_FOUND for a missing file', async () => {
    const result = await createFfprobeSourceProbe(toolDeps()).probe(join(temp.dir, 'nope.mov'));
    expect(result.ok ? undefined : result.error.code).toBe('CLIP_NOT_FOUND');
  });

  it('reports INPUT_CORRUPT for random bytes', async () => {
    const garbage = join(temp.dir, 'garbage.mp4');
    await writeFile(
      garbage,
      new Uint8Array(50_000).map((_, i) => (i * 7919) % 251),
    );
    const result = await createFfprobeSourceProbe(toolDeps()).probe(garbage);
    expect(result.ok ? undefined : result.error.code).toBe('INPUT_CORRUPT');
  });
});

describe.skipIf(!ffmpegPresent)('temporary node ProcessRunner', () => {
  it('streams stdout and reports exit codes', async () => {
    const runner = createNodeProcessRunner();
    const deps = toolDeps();
    const lines: string[] = [];
    const result = await runner.run(
      { file: deps.ffmpegPath, args: ['-hide_banner', '-v', 'info', '-i', '/nonexistent.mov'] },
      { onStderrLine: (line) => lines.push(line) },
    );
    expect(result.ok ? undefined : result.error.kind).toBe('exit');
    expect(lines.some((line) => line.includes('No such file'))).toBe(true);
  });
});
