import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createNodeWorkFs } from '@reelsmith/platform';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createNodeOutputFs } from '../../src/adapters/node-output-fs.adapter.js';
import { outputArgs } from '../../src/domain/encoder-args.js';
import { SHARE_LIMIT_BYTES } from '../../src/domain/share-copy.js';
import { createEncode } from '../../src/encode.js';
import {
  encoders,
  ffmpegPresent,
  ffmpegSync,
  ffprobeJson,
  makeTempDir,
  toolDeps,
} from './ffmpeg-env.js';

const RATE = { num: 30, den: 1 };
const SECONDS = 30;

/**
 * A grainy 1080×1920 test pattern with a tone, written like a reel (10 Mb/s): over 28 MB.
 * `grain` 12 is like a dim phone clip; 60 is pure noise that no encoder can squeeze much.
 */
function makeBigReel(path: string, grain = 12): void {
  ffmpegSync([
    ...[
      '-f',
      'lavfi',
      '-i',
      `testsrc2=s=1080x1920:r=30:d=${String(SECONDS)},noise=alls=${String(grain)}:allf=t`,
    ],
    ...['-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${String(SECONDS)}`],
    ...outputArgs(RATE, encoders),
    path,
  ]);
}

function audioMd5(path: string): string {
  return ffmpegSync([
    '-loglevel',
    'error',
    '-i',
    path,
    '-map',
    '0:a:0',
    '-c',
    'copy',
    '-f',
    'md5',
    '-',
  ]);
}

function videoStream(path: string): Record<string, unknown> {
  const json = ffprobeJson(path, ['-count_frames', '-select_streams', 'v:0']) as {
    streams: Record<string, unknown>[];
  };
  return json.streams[0] ?? {};
}

describe.skipIf(!ffmpegPresent)('makeShareCopy (real ffmpeg)', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;
  const encode = () => createEncode({ ...toolDeps(), fs: createNodeOutputFs(createNodeWorkFs()) });

  beforeAll(async () => {
    temp = await makeTempDir();
  });

  afterAll(async () => {
    await temp.cleanup();
  });

  it('fits a big reel under 28 MB with the same frames, tags and untouched audio', async () => {
    const reelPath = join(temp.dir, 'take1.mp4');
    const sharePath = join(temp.dir, 'take1 share.mp4');
    makeBigReel(reelPath);
    expect(statSync(reelPath).size).toBeGreaterThan(SHARE_LIMIT_BYTES);

    const result = await encode().makeShareCopy({ reelPath, sharePath });
    if (!result.ok) throw new Error(result.error.message);
    if (result.value.kind !== 'made') throw new Error(JSON.stringify(result.value));

    expect(statSync(sharePath).size).toBeLessThanOrEqual(SHARE_LIMIT_BYTES);
    expect(result.value.sizeBytes).toBe(statSync(sharePath).size);
    const main = videoStream(reelPath);
    const share = videoStream(sharePath);
    expect(share['nb_read_frames']).toBe(main['nb_read_frames']);
    expect(share).toMatchObject({
      width: 1080,
      height: 1920,
      color_space: 'bt709',
      color_range: 'tv',
    });
    expect(share['r_frame_rate']).toBe('30/1');
    expect(audioMd5(sharePath)).toBe(audioMd5(reelPath));
  });

  it('on footage the encoder cannot squeeze, keeps the limit or warns and leaves nothing', async () => {
    // VideoToolbox stays near 29 Mb/s on pure noise whatever bitrate it is asked for.
    const reelPath = join(temp.dir, 'noise.mp4');
    const sharePath = join(temp.dir, 'noise share.mp4');
    makeBigReel(reelPath, 60);
    const result = await encode().makeShareCopy({ reelPath, sharePath });
    if (!result.ok) throw new Error(result.error.message);
    if (result.value.kind === 'made') {
      expect(statSync(sharePath).size).toBeLessThanOrEqual(SHARE_LIMIT_BYTES);
    } else {
      expect(result.value).toMatchObject({
        kind: 'skipped',
        warning: { code: 'SHARE_COPY_TOO_BIG' },
      });
      expect(existsSync(sharePath) || existsSync(`${sharePath}.part`)).toBe(false);
    }
  });

  it('leaves a small reel alone', async () => {
    const reelPath = join(temp.dir, 'small.mp4');
    ffmpegSync([
      ...['-f', 'lavfi', '-i', 'testsrc2=s=1080x1920:r=30:d=2'],
      ...['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2'],
      ...outputArgs(RATE, encoders),
      reelPath,
    ]);
    const result = await encode().makeShareCopy({
      reelPath,
      sharePath: join(temp.dir, 'small share.mp4'),
    });
    expect(result.ok && result.value.kind).toBe('not-needed');
  });
});
