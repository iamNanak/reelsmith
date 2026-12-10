import { execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFfprobeSourceProbe } from '../../src/adapters/ffprobe-source-probe.adapter.js';
import { createNodeFileHead } from '../../src/adapters/node-file-head.adapter.js';
import { probeBroll } from '../../src/application/probe-broll.js';
import { ffmpegPresent, ffmpegSync, lavfi, makeTempDir, os, toolDeps } from './ffmpeg-env.js';

const SIPS = '/usr/bin/sips';
const sipsPresent = os === 'darwin' && existsSync(SIPS);

describe.skipIf(!ffmpegPresent)('probeBroll (real ffprobe)', () => {
  let dir = '';
  let cleanup: () => Promise<void> = () => Promise.resolve();
  beforeAll(async () => {
    ({ dir, cleanup } = await makeTempDir());
  });
  afterAll(() => cleanup());

  const run = (path: string) => {
    const tools = toolDeps();
    const { size, mtimeMs } = statSync(path);
    return probeBroll(
      {
        runner: tools.runner,
        probe: createFfprobeSourceProbe(tools),
        fileHead: createNodeFileHead(),
        os: tools.os,
      },
      { path, sizeBytes: size, mtimeMs, workDir: dir },
    );
  };

  it('a generated JPEG is an image of 640x360', async () => {
    const path = join(dir, 'frame.jpg');
    ffmpegSync([
      '-f',
      'lavfi',
      '-i',
      lavfi('testsrc', { size: '640x360' }),
      '-frames:v',
      '1',
      path,
    ]);
    expect(await run(path)).toEqual({
      ok: true,
      value: { kind: 'image', path, width: 640, height: 360 },
    });
  });

  it('a 2 s lavfi MP4 is a video of about 2 s', async () => {
    const path = join(dir, 'clip.mp4');
    const source = lavfi('testsrc', { size: '320x240', rate: 25, duration: 2 });
    ffmpegSync(['-f', 'lavfi', '-i', source, '-pix_fmt', 'yuv420p', '-c:v', 'mpeg4', path]);
    const result = await run(path);
    expect(result.ok && result.value.kind).toBe('video');
    expect(result.ok && result.value.durationMs).toBeGreaterThan(1900);
    expect(result.ok && result.value.durationMs).toBeLessThan(2200);
  });

  it('a WAV is BROLL_UNSUPPORTED', async () => {
    const path = join(dir, 'tone.wav');
    ffmpegSync(['-f', 'lavfi', '-i', 'sine=duration=1', path]);
    const result = await run(path);
    expect(!result.ok && result.error.code).toBe('BROLL_UNSUPPORTED');
  });

  it.skipIf(!sipsPresent)('a sips-made HEIC is an image with a cached PNG path', async () => {
    const jpg = join(dir, 'src.jpg');
    const heic = join(dir, 'photo one.heic');
    ffmpegSync(['-f', 'lavfi', '-i', lavfi('testsrc', { size: '640x360' }), '-frames:v', '1', jpg]);
    execFileSync(SIPS, ['-s', 'format', 'heic', jpg, '--out', heic], { stdio: 'ignore' });
    const result = await run(heic);
    expect(result.ok && result.value).toMatchObject({ kind: 'image', width: 640, height: 360 });
    const cached = result.ok ? result.value.path : '';
    expect(cached).toMatch(/broll-cache\/[0-9a-f]{16}\.png$/);
    expect(existsSync(cached)).toBe(true);
  });
});
