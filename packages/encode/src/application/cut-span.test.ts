import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { ProbeFacts } from '../domain/probe-facts.js';
import type { AssetLibrary } from '../ports/asset-library.port.js';
import type { Command, ProcessRunner } from '../ports/process-runner.port.js';
import { cutSpan } from './cut-span.js';
import type { EncoderDeps } from './output-checks.js';

const SOURCE = '/v/podcast.mp4';
const OUT = '/w/cuts/c10-90.mp4';

const EVEN = { avgFrameRate: { num: 30, den: 1 }, rFrameRate: { num: 30, den: 1 } };
/** A copy over a joined or frame-dropping stretch: frame times are not even any more. */
const UNEVEN = { avgFrameRate: { num: 7741440, den: 258403 }, rFrameRate: { num: 30, den: 1 } };

const video = (durationMs: number, rates = EVEN): ProbeFacts => ({
  formatName: 'mov,mp4',
  durationMs,
  video: {
    codec: 'h264',
    width: 1280,
    height: 720,
    displayWidth: 1280,
    displayHeight: 720,
    rotation: 0,
    pixFmt: 'yuv420p',
    bitDepth: 8,
    ...rates,
    durationMs,
  },
});

function fake(packets: string, ffmpegFails = false, partRates = [EVEN]) {
  const commands: Command[] = [];
  const fsCalls: string[] = [];
  const runner: ProcessRunner = {
    run: (cmd) => {
      commands.push(cmd);
      if (ffmpegFails && cmd.file === '/bin/ffmpeg') {
        return Promise.resolve(
          err({ kind: 'exit', command: 'ffmpeg', exitCode: 1, stderrTail: 'boom' }),
        );
      }
      const stdout = new TextEncoder().encode(cmd.file === '/bin/ffprobe' ? packets : '');
      return Promise.resolve(ok({ exitCode: 0, stdout, stderrTail: '' }));
    },
    spawn: () => {
      throw new Error('not used');
    },
    spawnFrames: () => {
      throw new Error('not used');
    },
  };
  const sizes: Record<string, number> = { [SOURCE]: 7_200_000, [`${OUT}.part`]: 62_000 };
  let partProbes = 0;
  const probe = (path: string): Promise<Result<ProbeFacts, EngineError>> => {
    const ms = sizes[path];
    const rates = path === SOURCE ? EVEN : (partRates[partProbes++] ?? EVEN);
    return Promise.resolve(
      ms === undefined ? err(engineError('CLIP_NOT_FOUND', path)) : ok(video(ms, rates)),
    );
  };
  const deps: EncoderDeps = {
    runner,
    ffmpegPath: '/bin/ffmpeg',
    ffprobePath: '/bin/ffprobe',
    probe: { probe },
    fs: {
      rename: (from, to) => Promise.resolve(void fsCalls.push(`rename ${from} → ${to}`)),
      remove: (path) => Promise.resolve(void fsCalls.push(`remove ${path}`)),
      freeBytes: () => Promise.resolve(1e12),
    },
    assets: {} as AssetLibrary,
    encoders: { video: 'h264_videotoolbox', audio: 'aac_at' },
  };
  return { deps, commands, fsCalls };
}

const req = { input: SOURCE, outPath: OUT, startMs: 3_600_400, endMs: 3_660_000 };

describe('cutSpan', () => {
  it('stream-copies from a keyframe within 3 s and says where the file starts', async () => {
    const f = fake('3598.000000,K__\n3600.000000,K__\n3600.033333,___\n');
    const result = await cutSpan(f.deps, req);
    expect(result).toEqual(
      ok({ path: OUT, offsetMs: 3_600_000, mode: 'copy', durationMs: 62_000 }),
    );
    const ffmpeg = f.commands.find((c) => c.file === '/bin/ffmpeg');
    expect(ffmpeg?.args).toContain('copy');
    expect(f.fsCalls).toEqual([`rename ${OUT}.part → ${OUT}`]);
  });

  it('re-encodes when the copied frames are uneven, so render sees a steady frame grid', async () => {
    const f = fake('3600.000000,K__\n', false, [UNEVEN, EVEN]);
    const result = await cutSpan(f.deps, req);
    expect(result.ok && result.value).toMatchObject({ offsetMs: 3_600_400, mode: 'encode' });
    const runs = f.commands.filter((c) => c.file === '/bin/ffmpeg').map((c) => c.args);
    expect(runs.map((a) => a.includes('copy'))).toEqual([true, false]);
    expect(runs[1]).toContain('cfr');
    expect(f.fsCalls).toEqual([`remove ${OUT}.part`, `rename ${OUT}.part → ${OUT}`]);
  });

  it('re-encodes frame-exact when the last keyframe is too far back', async () => {
    const f = fake('3590.000000,K__\n');
    const result = await cutSpan(f.deps, req);
    expect(result.ok && result.value).toMatchObject({ offsetMs: 3_600_400, mode: 'encode' });
    expect(f.commands.find((c) => c.file === '/bin/ffmpeg')?.args).toContain('h264_videotoolbox');
  });

  it('removes the part file when ffmpeg fails', async () => {
    const f = fake('3600.000000,K__\n', true);
    const result = await cutSpan(f.deps, req);
    expect(result.ok).toBe(false);
    expect(f.fsCalls).toEqual([`remove ${OUT}.part`]);
  });
});
