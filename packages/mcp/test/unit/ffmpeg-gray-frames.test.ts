import type { ProcessRunner } from '@reelsmith/platform';
import { ok } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createFfmpegGrayFrames } from '../../src/adapters/real/ffmpeg-gray-frames.adapter.js';

const W = 216;
const H = 384;

function fakeRunner(ran: string[][]): ProcessRunner {
  const run: ProcessRunner['run'] = (cmd) => {
    ran.push([...cmd.args]);
    return Promise.resolve(ok({ exitCode: 0, stdout: new Uint8Array(W * H), stderrTail: '' }));
  };
  return { run } as ProcessRunner;
}

describe('ffmpeg gray frames adapter', () => {
  it('crops to the 9:16 centre before scaling', async () => {
    const ran: string[][] = [];
    const sampler = createFfmpegGrayFrames({
      runner: fakeRunner(ran),
      findBinary: () => Promise.resolve('/bin/ffmpeg'),
    });
    const r = await sampler.sample({ path: '/clip.mp4', atMs: [1000], width: W, height: H });
    expect(r.ok && r.value).toHaveLength(1);
    const filter = ran[0]?.[ran[0].indexOf('-vf') + 1];
    expect(filter).toBe('crop=min(iw\\,ih*216/384):min(ih\\,iw*384/216),scale=216:384,format=gray');
  });
});
