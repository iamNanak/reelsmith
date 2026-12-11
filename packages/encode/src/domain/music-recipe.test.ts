import { describe, expect, it } from 'vitest';
import type { LoudnormMeasurement } from './loudnorm.js';
import type { MusicProcessing, MusicTrack } from './music-catalog.js';
import {
  checkProcessedMusic,
  musicGainDb,
  musicLoudnessArgs,
  musicMeasureArgs,
  musicProcessArgs,
} from './music-recipe.js';

const processing: MusicProcessing = {
  sampleRate: 48_000,
  channels: 2,
  codec: 'flac',
  extension: '.flac',
  loudnessLufs: -18,
  truePeakDb: -1.5,
  durationToleranceMs: 50,
  loudnessToleranceLu: 1,
};

function track(cut: Partial<MusicTrack['cut']> = {}): MusicTrack {
  return {
    id: 't',
    title: 'T',
    author: 'A',
    moods: ['chill'],
    bpm: 90,
    bpmAlternatives: [],
    tempoConfidence: 0.5,
    firstBeatMs: 0,
    energy: 'low',
    vocals: false,
    durationMs: 60_000,
    note: 'n',
    source: {
      pageUrl: 'https://example.org/p',
      downloadUrl: 'https://example.org/f.wav',
      licence: 'CC0-1.0',
      licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
      licenceProof: 'CC0',
      retrieved: '2026-12-07',
      sha256: 'a'.repeat(64),
      bytes: 1,
      extension: '.wav',
    },
    cut: { startMs: 70_000, repeat: 1, fadeInMs: 1000, fadeOutMs: 3000, ...cut },
  };
}

const measured = (inputI: number, inputTp: number): LoudnormMeasurement => ({
  inputI,
  inputTp,
  inputLra: 5,
  inputThresh: -30,
  targetOffset: 0,
});

const afOf = (args: readonly string[]): string => args[args.indexOf('-af') + 1] ?? '';

describe('music recipe', () => {
  it('measures the exact section, by sample, with its fades, at 48 kHz stereo', () => {
    const args = musicMeasureArgs({ track: track(), processing, inputPath: '/o/t.wav' });
    expect(args).toContain('/o/t.wav');
    expect(args).not.toContain('-stream_loop');
    expect(afOf(args)).toBe(
      'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,' +
        'atrim=start_sample=3360000:end_sample=6240000,asetpts=PTS-STARTPTS,' +
        'afade=t=in:start_sample=0:nb_samples=48000,' +
        'afade=t=out:start_sample=2736000:nb_samples=144000,' +
        'loudnorm=I=-18:TP=-1.5:print_format=json',
    );
    expect(args.slice(-3)).toEqual(['-f', 'null', '-']);
  });

  it('reads a short loop file `repeat` times and leaves out a zero fade', () => {
    const args = musicMeasureArgs({
      track: track({ startMs: 0, repeat: 3, fadeInMs: 0 }),
      processing,
      inputPath: '/o/t.wav',
    });
    expect(args.slice(args.indexOf('-stream_loop'), args.indexOf('-stream_loop') + 2)).toEqual([
      '-stream_loop',
      '2',
    ]);
    expect(afOf(args)).not.toContain('afade=t=in');
  });

  it('aims one gain at the target loudness, but never past the true-peak ceiling', () => {
    expect(musicGainDb(measured(-10.12, -0.2), processing)).toBe(-7.88);
    expect(musicGainDb(measured(-26.5, -3.8), processing)).toBe(2.3);
  });

  it('writes 16-bit 48 kHz stereo FLAC with the gain, no metadata, bit-exact flags', () => {
    const args = musicProcessArgs({
      track: track(),
      processing,
      inputPath: '/o/t.wav',
      outputPath: '/m/t.flac.part',
      gainDb: -7.884,
    });
    expect(afOf(args)).toMatch(/nb_samples=144000,volume=volume=-7\.88dB$/);
    expect(args.join(' ')).toContain('-c:a flac -sample_fmt s16 -ar 48000 -ac 2');
    expect(args.join(' ')).toContain('-map_metadata -1 -fflags +bitexact -flags:a +bitexact');
    expect(args.slice(-4)).toEqual(['-f', 'flac', '-y', '/m/t.flac.part']);
  });

  it('measures a whole processed file', () => {
    const args = musicLoudnessArgs('/m/t.flac', processing);
    expect(afOf(args)).toBe('loudnorm=I=-18:TP=-1.5:print_format=json');
  });

  it('checks the processed file by length, loudness and true peak, not by bytes', () => {
    const good = { durationMs: 60_020, integratedLufs: -18.3, truePeakDb: -1.6 };
    const req = { track: track(), processing, expectedLufs: -18 };
    expect(checkProcessedMusic({ ...req, facts: good })).toEqual([]);
    const bad = { durationMs: 59_000, integratedLufs: -21, truePeakDb: 0.2 };
    expect(checkProcessedMusic({ ...req, facts: bad })).toEqual([
      'length 59000 ms, expected 60000 ms',
      'loudness -21.0 LUFS, expected -18.0 LUFS',
      'true peak 0.2 dBTP is over -1.5',
    ]);
  });
});
