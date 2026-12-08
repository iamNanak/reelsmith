import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { ProbeFacts } from '../domain/probe-facts.js';
import type { AssetLibrary } from '../ports/asset-library.port.js';
import type { Command, ProcessRunner } from '../ports/process-runner.port.js';
import { makeBackdrop, type BackdropRequest } from './make-backdrop.js';
import type { EncoderDeps } from './output-checks.js';

const RATE = { num: 30, den: 1 };

/** What ffprobe reports for the finished `.part` (frames set per test). */
function encoded(frameCount: number): ProbeFacts {
  const ms = (frameCount * 1000) / 30;
  return {
    formatName: 'mov,mp4',
    durationMs: ms,
    video: {
      codec: 'h264',
      width: 1080,
      height: 1920,
      displayWidth: 1080,
      displayHeight: 1920,
      rotation: 0,
      pixFmt: 'yuv420p',
      bitDepth: 8,
      frameCount,
      durationMs: ms,
    },
    audio: { codec: 'aac', sampleRate: 48000, channels: 2, durationMs: ms },
  };
}

const voice: ProbeFacts = {
  formatName: 'mov,mp4,m4a',
  durationMs: 4560,
  audio: { codec: 'aac', sampleRate: 44100, channels: 1, durationMs: 4558 },
};

interface Fake {
  readonly deps: EncoderDeps;
  readonly ffmpegArgs: string[][];
  readonly fsCalls: string[];
}

function fake(opts: { probes: Record<string, Result<ProbeFacts, EngineError>>; fail?: boolean }) {
  const ffmpegArgs: string[][] = [];
  const fsCalls: string[] = [];
  const runner: ProcessRunner = {
    run: (cmd: Command) => {
      ffmpegArgs.push([...cmd.args]);
      return Promise.resolve(
        opts.fail === true
          ? err({ kind: 'exit', command: cmd.file, exitCode: 1, stderrTail: 'boom' })
          : ok({ exitCode: 0, stdout: new Uint8Array(), stderrTail: '' }),
      );
    },
    spawn: () => {
      throw new Error('not used');
    },
    spawnFrames: () => {
      throw new Error('not used');
    },
  };
  const deps: EncoderDeps = {
    runner,
    ffmpegPath: '/bin/ffmpeg',
    ffprobePath: '/bin/ffprobe',
    probe: {
      probe: (path) =>
        Promise.resolve(opts.probes[path] ?? err(engineError('CLIP_NOT_FOUND', path))),
    },
    fs: {
      rename: (from, to) => Promise.resolve(void fsCalls.push(`rename ${from} → ${to}`)),
      remove: (path) => Promise.resolve(void fsCalls.push(`remove ${path}`)),
      freeBytes: () => Promise.resolve(1e12),
    },
    assets: {} as AssetLibrary,
    encoders: { video: 'h264_videotoolbox', audio: 'aac_at' },
  };
  return { deps, ffmpegArgs, fsCalls } satisfies Fake;
}

const request: BackdropRequest = {
  outPath: '/w/story-1/sleep.mp4',
  colors: ['#0b1026', '#3a1c71', '#0e7c86'],
  frameRate: RATE,
  length: { kind: 'fixed', durationMs: 3001 },
};

describe('makeBackdrop', () => {
  it('encodes whole frames covering the length, checks the .part and renames it', async () => {
    const f = fake({ probes: { '/w/story-1/sleep.mp4.part': ok(encoded(91)) } });
    const result = await makeBackdrop(f.deps, request);
    expect(result).toEqual(
      ok(
        expect.objectContaining({
          outputPath: '/w/story-1/sleep.mp4',
          frameCount: 91,
          durationMs: 3033,
          frameRate: RATE,
          size: { width: 1080, height: 1920 },
        }),
      ),
    );
    expect(f.ffmpegArgs[0]).toContain('91');
    expect(f.fsCalls).toEqual(['rename /w/story-1/sleep.mp4.part → /w/story-1/sleep.mp4']);
  });

  it('times a voiceover backdrop from the voice: lead-in + voice + tail', async () => {
    const f = fake({
      probes: { '/u/vo.m4a': ok(voice), '/w/story-1/sleep.mp4.part': ok(encoded(182)) },
    });
    const length = { kind: 'voiceover', path: '/u/vo.m4a', leadInMs: 500, tailMs: 1000 } as const;
    const result = await makeBackdrop(f.deps, { ...request, length });
    // 500 + 4558 + 1000 = 6058 ms → 182 frames (6066.7 ms).
    expect(result.ok && result.value.durationMs).toBe(6066);
    const args = f.ffmpegArgs[0] ?? [];
    expect(args.slice(6, 8)).toEqual(['-i', '/u/vo.m4a']);
    expect(args[args.indexOf('-frames:v') + 1]).toBe('182');
  });

  it('removes the .part when the encoded file fails its checks', async () => {
    const f = fake({ probes: { '/w/story-1/sleep.mp4.part': ok(encoded(60)) } });
    const result = await makeBackdrop(f.deps, request);
    expect(result.ok ? 'ok' : result.error.code).toBe('OUTPUT_INVALID');
    expect(f.fsCalls).toEqual(['remove /w/story-1/sleep.mp4.part']);
  });

  it('refuses a voiceover without sound, and a story past the limit, before encoding', async () => {
    const silentVideo: ProbeFacts = { formatName: 'mov,mp4', durationMs: 1000 };
    const f = fake({ probes: { '/u/vo.mov': ok(silentVideo), '/u/long.m4a': ok(voice) } });
    const noAudio = await makeBackdrop(f.deps, {
      ...request,
      length: { kind: 'voiceover', path: '/u/vo.mov', leadInMs: 500, tailMs: 1000 },
    });
    const tooLong = await makeBackdrop(f.deps, {
      ...request,
      maxDurationMs: 5000,
      length: { kind: 'voiceover', path: '/u/long.m4a', leadInMs: 500, tailMs: 1000 },
    });
    expect(noAudio.ok ? 'ok' : noAudio.error.code).toBe('VOICEOVER_NO_AUDIO');
    expect(tooLong.ok ? 'ok' : tooLong.error.code).toBe('STORY_TOO_LONG');
    expect(f.ffmpegArgs).toEqual([]);
  });

  it('refuses bad colours and removes the .part when ffmpeg fails', async () => {
    const f = fake({ probes: {}, fail: true });
    const badColours = await makeBackdrop(f.deps, { ...request, colors: ['#fff'] });
    expect(badColours.ok ? 'ok' : badColours.error.code).toBe('BACKDROP_INVALID');
    const failed = await makeBackdrop(f.deps, request);
    expect(failed.ok).toBe(false);
    expect(f.fsCalls).toEqual(['remove /w/story-1/sleep.mp4.part']);
  });

  it('reports progress from ffmpeg frame lines', async () => {
    const f = fake({ probes: { '/w/story-1/sleep.mp4.part': ok(encoded(91)) } });
    const seen: number[] = [];
    const runner = f.deps.runner;
    const deps: EncoderDeps = {
      ...f.deps,
      runner: {
        ...runner,
        run: (cmd, options) => {
          options?.onStderrLine?.('frame=45');
          return runner.run(cmd, options);
        },
      },
    };
    await makeBackdrop(deps, { ...request, onProgress: (p) => seen.push(Math.round(p.percent)) });
    expect(seen).toEqual([49, 100]);
  });
});
