// SSIM against a reference, on tiny synthetic clips made with ffmpeg.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { hasTool, runTool } from '../harness/run-tool.js';
import { bin } from '../../smoke/smoke-checks.js';
import { ssimCheck } from './case-checks.js';

const ffmpeg = bin('ffmpeg');
const dir = mkdtempSync(join(tmpdir(), 'golden-ssim-'));

async function testClip(name: string, frames: number): Promise<string> {
  const out = join(dir, name);
  const source = `testsrc2=size=160x284:rate=30`;
  const args = ['-v', 'error', '-y', '-f', 'lavfi', '-i', source, '-frames:v', String(frames)];
  const run = await runTool({ bin: ffmpeg, args: [...args, '-pix_fmt', 'yuv420p', out] });
  if (!run.ok) throw new Error(run.error);
  return out;
}

describe.skipIf(!hasTool(ffmpeg))('ssimCheck', () => {
  let a: string;
  let b: string;
  let short: string;

  beforeAll(async () => {
    a = await testClip('a.mp4', 12);
    b = await testClip('b.mp4', 12);
    short = await testClip('short.mp4', 9);
  });

  it('reports "no reference" as a skip, not a pass', async () => {
    expect(await ssimCheck(a, join(dir, 'missing.mp4'))).toMatchObject({
      status: 'skip',
      detail: 'no reference',
    });
  });

  it('passes identical renders', async () => {
    expect(await ssimCheck(a, b)).toMatchObject({ status: 'pass', metrics: { meanSsim: 1 } });
  });

  it('fails with both counts when the frame counts differ', async () => {
    expect(await ssimCheck(short, a)).toMatchObject({
      status: 'fail',
      detail: 'the new reel has 9 frames, the expected reel has 12',
    });
  });
});
