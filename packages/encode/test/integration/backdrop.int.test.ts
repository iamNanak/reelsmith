import { join } from 'node:path';
import { createNodeWorkFs } from '@reelsmith/platform';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEncode } from '../../src/encode.js';
import { createNodeOutputFs } from '../../src/adapters/node-output-fs.adapter.js';
import {
  ffmpegBytes,
  ffmpegPresent,
  ffmpegSync,
  lavfi,
  makeTempDir,
  toolDeps,
} from './ffmpeg-env.js';

const RATE = { num: 30, den: 1 };
const COLOURS = ['#0b1026', '#3a1c71', '#0e7c86'];

/** The top row of a 4×4 area downscale of the frame at `atS`: a cheap "did it move" probe. */
function meanRgb(path: string, atS: number): number[] {
  const bytes = ffmpegBytes([
    ...['-ss', String(atS), '-i', path, '-frames:v', '1'],
    ...['-vf', 'scale=4:4:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
  ]);
  return [...bytes.slice(0, 12)];
}

describe.skipIf(!ffmpegPresent || process.platform !== 'darwin')(
  'makeBackdrop (real ffmpeg)',
  () => {
    let temp: Awaited<ReturnType<typeof makeTempDir>>;
    const encode = () =>
      createEncode({ ...toolDeps(), fs: createNodeOutputFs(createNodeWorkFs()) });

    beforeAll(async () => {
      temp = await makeTempDir();
    });

    afterAll(async () => {
      await temp.cleanup();
    });

    it('writes a silent, slowly moving 9:16 backdrop with exact frames', async () => {
      const outPath = join(temp.dir, 'story.mp4');
      const result = await encode().makeBackdrop({
        outPath,
        colors: COLOURS,
        frameRate: RATE,
        length: { kind: 'fixed', durationMs: 4000 },
      });
      if (!result.ok) throw new Error(result.error.message);
      expect(result.value).toMatchObject({
        frameCount: 120,
        durationMs: 4000,
        outputPath: outPath,
      });
      expect(Math.abs(result.value.audioMs - 4000)).toBeLessThan(34);
      // The gradient turns: the first and last frames differ.
      expect(meanRgb(outPath, 0)).not.toEqual(meanRgb(outPath, 3.9));
    });

    it('carries a voiceover after the lead-in, padded to the last frame', async () => {
      const voice = join(temp.dir, 'voice.wav');
      ffmpegSync(['-f', 'lavfi', '-i', lavfi('sine', { frequency: 300, d: 2 }), voice]);
      const outPath = join(temp.dir, 'story-vo.mp4');
      const result = await encode().makeBackdrop({
        outPath,
        colors: COLOURS,
        frameRate: RATE,
        canvas: '16:9',
        length: { kind: 'voiceover', path: voice, leadInMs: 500, tailMs: 1000 },
      });
      if (!result.ok) throw new Error(result.error.message);
      expect(result.value).toMatchObject({ frameCount: 105, size: { width: 1920, height: 1080 } });
      expect(Math.abs(result.value.audioMs - 3500)).toBeLessThan(34);
    });
  },
);
