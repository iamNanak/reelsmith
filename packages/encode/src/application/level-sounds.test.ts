import { err, ok, type Timeline } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { ReelAudioSpec } from '../domain/reel-audio.js';
import type { PlacedSound } from '../domain/sfx-chain.js';
import type { ProcessRunner } from '../ports/process-runner.port.js';
import { LOUDNESS_CALIBRATION_DB as C } from '../domain/sfx-levels.js';
import { levelSounds } from './level-sounds.js';

const RATE = 48_000;

/** 2 s of a 0.25 1 kHz "voice" as f32le bytes: about −12 LUFS, peak −12.04 dBFS. */
function voiceBytes(): Uint8Array {
  const samples = new Float32Array(2 * RATE).map((_, i) => 0.25 * Math.sin((2 * Math.PI * i) / 48));
  return new Uint8Array(samples.buffer);
}

const r = (x: number) => Math.round(x * 100) / 100;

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
  const facts = (category: string) => ({ category, mixPeakDb: -10, activeLufs: -14 });

  it("sets each sound's loudness its role's step under the voice around it", async () => {
    const { deps: d, calls } = deps('voice');
    const impact = placed('hit', { sourceMs: 1000, level: facts('impact') });
    const click = placed('tap', { sourceMs: 1000, gainDb: -9, level: facts('ui-click') });
    const raw = placed('old', {});
    const out = await levelSounds(d, { audio: audio([impact, click, raw]), timeline });
    const [hit, tap, old] = out.sounds?.map((s) => s.gainDb) ?? [];
    // Voice ≈ −12 LUFS: impact −20 from a −14 LUFS sound → −6; click −26, trim −3 → −15.
    expect(hit).toBeCloseTo(-6 + C, 0);
    expect(tap).toBeCloseTo(-15 + C, 0);
    expect(old).toBe(-6);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.join(' ')).toContain('aresample=48000');
    expect(calls[0]?.join(' ')).toContain('pan=mono|c0=c0');
    expect(calls[0]?.join(' ')).toContain('-f f32le -');
  });

  it("holds a hit's peak under the voice's peak, and configured steps win", async () => {
    const impact = placed('hit', { sourceMs: 1000, level: facts('impact') });
    const out = await levelSounds(deps('voice').deps, {
      audio: audio([impact]),
      timeline,
      sfxLevels: { impact: 0 },
    });
    // By loudness it would be about +1.4; the ceiling is voice peak −12.04 minus −10 → −2.04.
    expect(out.sounds?.[0]?.gainDb).toBe(-2.04);
  });

  it('falls back to a typical voice with no audio or a failed decode, and skips work', async () => {
    const pop = placed('pop', { sourceMs: 0, level: facts('pop') });
    const fallback = r(-20 - 14 + C + 14);
    const mute = deps('voice');
    const silent = await levelSounds(mute.deps, { audio: audio([pop], false), timeline });
    expect(silent.sounds?.[0]?.gainDb).toBe(fallback);
    expect(mute.calls).toEqual([]);
    const failed = await levelSounds(deps('fail').deps, { audio: audio([pop]), timeline });
    expect(failed.sounds?.[0]?.gainDb).toBe(fallback);
    const none = deps('voice');
    const plain = audio([placed('old', {})]);
    expect(await levelSounds(none.deps, { audio: plain, timeline })).toBe(plain);
    expect(none.calls).toEqual([]);
  });
});
