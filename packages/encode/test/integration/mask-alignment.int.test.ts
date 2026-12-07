import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openSourceFrames } from '../../src/application/open-source-frames.js';
import { ffmpegPresent, ffmpegSync, makeTempDir } from './ffmpeg-env.js';
import { analysisFor, deps, expectAligned, squareClip, timeline } from './square-clips.js';

/*
 * The person mask must land on exactly the same output pixels as the picture. Each source
 * shows a white square that moves one step per frame; its mask (a different size, upright,
 * per 0003) has the same square. After cuts and cover fit, alpha must be 255 exactly where
 * the picture is white (±2 px at the edges, from scaling).
 */

const CASES = [
  { name: '16:9', source: '640x360', mask: '480x270', rotate: false },
  { name: '9:16', source: '360x640', mask: '270x480', rotate: false },
  { name: '9:16 stored sideways (rotation 90)', source: '360x640', mask: '270x480', rotate: true },
] as const;

describe.skipIf(!ffmpegPresent)('person mask alignment (real ffmpeg)', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;

  beforeAll(async () => {
    temp = await makeTempDir();
  });

  afterAll(async () => {
    await temp.cleanup();
  });

  it.each(CASES)('alpha matches the picture for a $name source', async (c) => {
    const tag = c.name.replace(/\W+/g, '-');
    const clip = join(temp.dir, `${tag}.mkv`);
    const mask = join(temp.dir, `${tag}-mask.mkv`);
    // A sideways phone clip: pixels stored turned clockwise, display matrix turns them back.
    const stored = c.rotate ? squareClip(c.source, 'yuv420p', ['transpose=clock']) : undefined;
    if (stored === undefined) {
      ffmpegSync(['-f', 'lavfi', '-i', squareClip(c.source, 'yuv420p'), '-c:v', 'ffv1', clip]);
    } else {
      const raw = join(temp.dir, `${tag}-raw.mkv`);
      ffmpegSync(['-f', 'lavfi', '-i', stored, '-c:v', 'ffv1', raw]);
      ffmpegSync(['-display_rotation:v:0', '90', '-i', raw, '-c', 'copy', clip]);
    }
    ffmpegSync(['-f', 'lavfi', '-i', squareClip(c.mask, 'gray'), '-c:v', 'ffv1', mask]);

    const source = openSourceFrames(deps(), {
      analysis: analysisFor(clip),
      timeline,
      maskPath: mask,
    });
    if (!source.ok) throw new Error(source.error.message);
    let index = 0;
    for await (const frame of source.value.frames()) {
      if (index === 0 || index === 15 || index === 44) expectAligned(frame);
      index += 1;
    }
    expect(index).toBe(45);
  });
});
