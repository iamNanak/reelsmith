import { describe, expect, it } from 'vitest';
import { aacArgs } from './encoder-args.js';
import { reelEncoderCommand } from './frame-mode.js';
import type { FrameSpanPlan } from './frame-spans.js';
import type { LoudnormMeasurement } from './loudnorm.js';
import type { ReelAudioSpec } from './reel-audio.js';
import { AUDIO_MP4_ARGS, reelAudioCommand } from './reel-audio-command.js';

const plan: FrameSpanPlan = {
  spans: [
    { startFrame: 0, endFrame: 30, outputStartFrame: 0, sourceStartSample: 0, sampleCount: 48_000 },
  ],
  frameCount: 30,
  sampleCount: 48_000,
};
const loudness: LoudnormMeasurement = {
  inputI: -20,
  inputTp: -10,
  inputLra: 4,
  inputThresh: -30,
  targetOffset: 0,
};
const audio: ReelAudioSpec = {
  sourcePath: '/c.mov',
  sourceHasAudio: true,
  plan,
  music: { path: '/m.mp3', fit: 'loop', gainDb: -6, fadeOutMs: 1000, duckDb: 12 },
  sounds: [{ id: 'pop', path: '/s/pop.wav', startSample: 4800, gainDb: -8 }],
};

const graphOf = (args: readonly string[]): string =>
  args[args.indexOf('-filter_complex') + 1] ?? '';

describe('reelAudioCommand', () => {
  const args = reelAudioCommand({ audio, loudness, encoder: 'aac_at', partPath: '/d/a.m4a.part' });

  it('opens the clip as input 0, then the music and each sound', () => {
    expect(args.slice(0, 2)).toEqual(['-hide_banner', '-nostdin']);
    expect(args.slice(args.indexOf('-i') - 1, args.indexOf('-filter_complex'))).toEqual([
      ...['-y', '-i', '/c.mov', '-stream_loop', '-1', '-i', '/m.mp3', '-i', '/s/pop.wav'],
    ]);
  });

  it('writes only the mixed audio as AAC in a fragmented MP4', () => {
    expect(args.slice(args.indexOf('-map'), args.indexOf('-map') + 3)).toEqual([
      ...['-map', '[reel_audio]', '-vn'],
    ]);
    const at = args.indexOf('-c:a');
    expect(args.slice(at, at + 8)).toEqual(aacArgs('aac_at'));
    expect(AUDIO_MP4_ARGS).toEqual([
      ...['-movflags', 'empty_moov+default_base_moof', '-frag_duration', '1000000', '-f', 'mp4'],
    ]);
    expect(args.slice(-7)).toEqual([...AUDIO_MP4_ARGS, '/d/a.m4a.part']);
  });

  it('mixes with the same graph text as the reel encoder', () => {
    const reel = reelEncoderCommand({
      audio: { ...audio, sourceInput: 1 },
      rate: { num: 30, den: 1 },
      size: { width: 1080, height: 1920 },
      loudness,
      partPath: '/d/r.mp4.part',
      encoders: { video: 'h264_videotoolbox', audio: 'aac_at' },
    });
    // Drop the reel's video chain, then number the reel's audio inputs from 0 as here.
    const reelAudio = graphOf(reel)
      .split(/(?<!\\);/)
      .filter((chain) => !chain.endsWith('[reel_video]'))
      .join(';')
      .replace(/\[(\d+):a:0\]/g, (_, n: string) => `[${String(Number(n) - 1)}:a:0]`);
    const own = graphOf(args);
    expect(own).toContain('[2:a:0]');
    expect(own).toContain('loudnorm=');
    expect(own).toBe(reelAudio);
  });

  it('passes the mix through unchanged when loudness has nothing to apply', () => {
    const silent = reelAudioCommand({
      audio: { sourcePath: '/c.mov', sourceHasAudio: false, plan },
      loudness: { ...loudness, inputI: Number.NEGATIVE_INFINITY },
      encoder: 'aac',
      partPath: '/d/a.m4a.part',
    });
    expect(graphOf(silent)).toMatch(/anull\[reel_audio\]$/);
  });
});
