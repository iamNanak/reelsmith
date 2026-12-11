// The real helper on a fixture frame with a burned-in caption centred at 60% of the height.
import { join } from 'node:path';
import { createNodeProcessRunner } from '@reelsmith/platform';
import { describe, expect, it } from 'vitest';
import { createAppleVisionTextFinder } from '../../src/adapters/apple-vision-text.adapter.js';
import { bin, visionHelper } from './env.js';

const fixture = join(import.meta.dirname, '../fixtures/caption-60.png');

describe.skipIf(visionHelper === undefined || bin.ffmpeg === undefined)(
  'Apple Vision text finder (real helper)',
  () => {
    it('finds the caption at 60% height in the full-size frame', async () => {
      const finder = createAppleVisionTextFinder({
        runner: createNodeProcessRunner(),
        ffmpeg: bin.ffmpeg ?? 'ffmpeg',
        helper: visionHelper ?? '',
      });
      const found = await finder.find({
        input: fixture,
        atMs: [0],
        size: { width: 480, height: 848 },
      });
      const caption = found?.[0]?.find((b) => b.text.includes('check'));
      expect(caption).toBeDefined();
      const middle = (caption?.y ?? 0) + (caption?.height ?? 0) / 2;
      expect(middle).toBeGreaterThan(0.57);
      expect(middle).toBeLessThan(0.63);
    }, 120_000);
  },
);
