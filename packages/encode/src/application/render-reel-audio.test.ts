import { ok, type Analysis, type Timeline } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { AudioEncoderId } from '../domain/encoder-args.js';
import type { AssetLibrary } from '../ports/asset-library.port.js';
import type { Command, ProcessRunner } from '../ports/process-runner.port.js';
import type { SourceProbe } from '../ports/source-probe.port.js';
import type { EncoderDeps } from './output-checks.js';
import { AUDIO_MASTER_MIME, renderReelAudio } from './render-reel-audio.js';

const LOUDNORM =
  '{"input_i":"-20.0","input_tp":"-3.0","input_lra":"2.0","input_thresh":"-30.0","target_offset":"0.0"}';

const analysis = {
  media: { path: '/c.mov', hasAudio: true, frameRate: { num: 30, den: 1 } },
  speech: [{ startMs: 0, endMs: 1000 }],
} as unknown as Analysis;
const timeline: Timeline = {
  durationMs: 1000,
  segments: [{ sourceStartMs: 0, sourceEndMs: 1000, outputStartMs: 0 }],
  words: [],
};

function fakeDeps(audio: AudioEncoderId, renameFails = false) {
  const commands: string[][] = [];
  const removed: string[] = [];
  const renamed: string[] = [];
  const runner = {
    run: (cmd: Command) => {
      commands.push([...cmd.args]);
      return Promise.resolve(ok({ exitCode: 0, stdout: new Uint8Array(), stderrTail: LOUDNORM }));
    },
  } as unknown as ProcessRunner;
  const fs = {
    rename: (from: string) => {
      if (renameFails) return Promise.reject(new Error('EXDEV: cross-device link'));
      renamed.push(from);
      return Promise.resolve();
    },
    remove: (path: string) => {
      removed.push(path);
      return Promise.resolve();
    },
    freeBytes: () => Promise.resolve(Number.MAX_SAFE_INTEGER),
  };
  const deps: EncoderDeps = {
    runner,
    ffmpegPath: 'ffmpeg',
    ffprobePath: 'ffprobe',
    fs,
    probe: {} as SourceProbe,
    assets: {} as AssetLibrary,
    encoders: { video: 'h264_videotoolbox', audio },
  };
  return { deps, commands, removed, renamed };
}

describe('renderReelAudio', () => {
  it.each([
    ['aac_at', 2112],
    ['aac', 1024],
  ] as const)('reports the %s encoder delay so the Studio can skip it', async (id, priming) => {
    const { deps, commands, renamed } = fakeDeps(id);
    const out = await renderReelAudio(deps, { analysis, timeline, outPath: '/d/a.m4a' });
    expect(out).toEqual(
      ok({
        outputPath: '/d/a.m4a',
        mime: AUDIO_MASTER_MIME,
        primingSamples: priming,
        sampleRate: 48_000,
      }),
    );
    const last = commands.at(-1) ?? [];
    expect(last[last.indexOf('-c:a') + 1]).toBe(id);
    expect(renamed).toEqual(['/d/a.m4a.part']);
  });

  it('removes the .part and returns an error when the rename fails', async () => {
    const { deps, removed } = fakeDeps('aac_at', true);
    const out = await renderReelAudio(deps, { analysis, timeline, outPath: '/d/a.m4a' });
    expect(out.ok).toBe(false);
    expect(!out.ok && out.error.code).toBe('ENCODE_FAILED');
    expect(!out.ok && out.error.message).toContain('EXDEV');
    expect(removed).toEqual(['/d/a.m4a.part']);
  });
});
