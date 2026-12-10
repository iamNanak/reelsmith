import { ok } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { FrameSpanPlan } from '../domain/frame-spans.js';
import type { ReelAudioSpec } from '../domain/reel-audio.js';
import type { Command, ProcessRunner } from '../ports/process-runner.port.js';
import { levelVoice } from './level-voice.js';

const plan: FrameSpanPlan = {
  spans: [
    { startFrame: 0, endFrame: 30, outputStartFrame: 0, sourceStartSample: 0, sampleCount: 48_000 },
  ],
  frameCount: 30,
  sampleCount: 48_000,
};

function loudnorm(inputI: number): string {
  const n = String(inputI);
  return `{"input_i":"${n}","input_tp":"-3.0","input_lra":"2.0","input_thresh":"-25.0","target_offset":"0.0"}`;
}

function fakeDeps(levels: readonly number[]) {
  const graphs: string[] = [];
  const runner = {
    run: (cmd: Command) => {
      graphs.push(cmd.args[cmd.args.indexOf('-filter_complex') + 1] ?? '');
      const level = levels[graphs.length - 1] ?? -20;
      return Promise.resolve(
        ok({ exitCode: 0, stdout: new Uint8Array(), stderrTail: loudnorm(level) }),
      );
    },
  } as unknown as ProcessRunner;
  return { deps: { runner, ffmpegPath: 'ffmpeg', ffprobePath: 'ffprobe' }, graphs };
}

const base: ReelAudioSpec = { sourcePath: '/c.mov', sourceHasAudio: true, plan };

describe('levelVoice', () => {
  it('measures the voice dry, then cleaned, and makes up the difference', async () => {
    const { deps, graphs } = fakeDeps([-14.8, -19.5]);
    const censor = { mode: 'bleep' as const, ranges: [{ startMs: 100, endMs: 200 }] };
    const leveled = await levelVoice(deps, { ...base, voice: { enhance: 'standard', censor } });
    expect(leveled.ok && leveled.value.voice).toEqual({
      enhance: 'standard',
      censor,
      makeupDb: 4.7,
    });
    expect(graphs).toHaveLength(2);
    expect(graphs[0]).not.toContain('afftdn');
    expect(graphs[1]).toContain('afftdn');
    // The bleep is left out of both: only the clean-up's own change is measured.
    expect(graphs.join(';')).not.toContain('aeval');
  });

  it('runs nothing without a clean-up or without source audio', async () => {
    const { deps, graphs } = fakeDeps([]);
    const censor = { mode: 'mute' as const, ranges: [{ startMs: 100, endMs: 200 }] };
    expect(await levelVoice(deps, { ...base, voice: { censor } })).toEqual(
      ok({ ...base, voice: { censor } }),
    );
    const silent = { ...base, sourceHasAudio: false, voice: { enhance: 'light' as const } };
    expect(await levelVoice(deps, silent)).toEqual(ok(silent));
    expect(graphs).toEqual([]);
  });
});
