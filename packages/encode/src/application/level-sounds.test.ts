import { err, ok, type Timeline } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { ReelAudioSpec } from '../domain/reel-audio.js';
import type { PlacedSound } from '../domain/sfx-chain.js';
import type { ProcessRunner } from '../ports/process-runner.port.js';
import { levelSounds } from './level-sounds.js';

const RATE = 16_000;

/** 2 s of a 0.25-peak "voice" (−12.04 dBFS) as f32le bytes. */
function voiceBytes(): Uint8Array {
  const samples = new Float32Array(2 * RATE).map((_, i) => (i % 2 === 0 ? 0.25 : -0.25));
  return new Uint8Array(samples.buffer);
}

function deps(reply: 'voice' | 'fail') {
  const calls: string[][] = [];
  const runner: ProcessRunner = {
    run: (cmd) => {
      calls.push([...cmd.args]);
      if (reply === 'fail') {
        return Promise.resolve(err({ kind: 'exit', command: 'ffmpeg', stderrTail: 'bad' }));
      }
      return Promise.resolve(ok({ exitCode: 0, stdout: voiceBytes(), stderrTail: '' }));
    },
    spawn: () => {
      throw new Error('not used');
    },
    spawnFrames: () => {
      throw new Error('not used');
    },
  };
  return { deps: { runner, ffmpegPath: '/bin/ffmpeg', ffprobePath: '/bin/ffprobe' }, calls };
}

const word = (i: number, startMs: number, endMs: number) => ({
  i,
  text: `w${String(i)}`,
  emphasis: false,
  source: { startMs, endMs },
  output: { startMs, endMs },
});
const timeline: Timeline = {
  durationMs: 2000,
  segments: [{ sourceStartMs: 0, sourceEndMs: 2000, outputStartMs: 0 }],
  words: [word(0, 0, 900), word(1, 1000, 1900)],
};

const placed = (id: string, extra: Partial<PlacedSound>): PlacedSound => ({
  id,
  path: `/s/${id}.wav`,
  startSample: 0,
  gainDb: -6,
  ...extra,
});

function audio(sounds: readonly PlacedSound[], sourceHasAudio = true): ReelAudioSpec {
  return {
    sourcePath: '/clip.mov',
    sourceHasAudio,
    plan: { spans: [], frameCount: 0, sampleCount: 0 },
    sounds,
  };
}

describe('levelSounds', () => {
  it("sets each sound's peak its role's step under the measured voice peak", async () => {
    const { deps: d, calls } = deps('voice');
    const impact = placed('hit', { level: { category: 'impact', mixPeakDb: -4 } });
    const click = placed('tap', { gainDb: -9, level: { category: 'ui-click', mixPeakDb: -4 } });
    const raw = placed('old', {});
    const out = await levelSounds(d, { audio: audio([impact, click, raw]), timeline });
    // Voice −12.04: impact −20.04 → gain −16.04; click −26.04, plan trim −3 → gain −25.04.
    expect(out.sounds?.map((s) => s.gainDb)).toEqual([-16.04, -25.04, -6]);
    expect(calls[0]?.join(' ')).toContain('pan=mono|c0=c0');
    expect(calls[0]?.join(' ')).toContain('-f f32le -');
  });

  it('configured steps win over the defaults', async () => {
    const impact = placed('hit', { level: { category: 'impact', mixPeakDb: -4 } });
    const out = await levelSounds(deps('voice').deps, {
      audio: audio([impact]),
      timeline,
      sfxLevels: { impact: -4 },
    });
    expect(out.sounds?.[0]?.gainDb).toBe(-12.04);
  });

  it('falls back to a typical voice peak with no audio or a failed decode, and skips work', async () => {
    const pop = placed('pop', { level: { category: 'pop', mixPeakDb: -4 } });
    const mute = deps('voice');
    const silent = await levelSounds(mute.deps, { audio: audio([pop], false), timeline });
    expect(silent.sounds?.[0]?.gainDb).toBe(-20);
    expect(mute.calls).toEqual([]);
    const failed = await levelSounds(deps('fail').deps, { audio: audio([pop]), timeline });
    expect(failed.sounds?.[0]?.gainDb).toBe(-20);
    const none = deps('voice');
    const plain = audio([placed('old', {})]);
    expect(await levelSounds(none.deps, { audio: plain, timeline })).toBe(plain);
    expect(none.calls).toEqual([]);
  });
});
