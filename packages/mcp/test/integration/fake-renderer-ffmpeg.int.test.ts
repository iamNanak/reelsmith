import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFakeReelRenderer } from '../../src/adapters/fakes/fake-reel-renderer.adapter.js';
import { createSystemClock } from '../../src/adapters/system.adapter.js';
import { exampleAnalysis, examplePlan } from '../fixtures.js';

const ffmpeg = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg'].find(
  (path) => existsSync(path),
);

describe.skipIf(ffmpeg === undefined)('fake renderer with ffmpeg', () => {
  it('writes a real MP4 (testsrc) through a .part file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'reelsmith-ffmpeg-'));
    const outPath = join(dir, 'take1.mp4');
    const renderer = createFakeReelRenderer({
      clock: createSystemClock(),
      ...(ffmpeg === undefined ? {} : { ffmpegPath: ffmpeg }),
    });
    // The fake checks the clip exists, as the real renderer does; it never decodes it.
    const clipPath = join(dir, 'take1.mov');
    await writeFile(clipPath, 'fake clip bytes');
    const example = exampleAnalysis();
    const analysis = { ...example, media: { ...example.media, path: clipPath } };
    const result = await renderer.render({ plan: examplePlan(), analysis, outPath });
    expect(result.ok).toBe(true);
    expect(existsSync(`${outPath}.part`)).toBe(false);
    const bytes = await readFile(outPath);
    expect(bytes.subarray(4, 8).toString('latin1')).toBe('ftyp');
    await rm(dir, { recursive: true, force: true });
  });
});
