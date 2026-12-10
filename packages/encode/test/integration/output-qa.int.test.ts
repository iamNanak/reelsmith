import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkOutput, type OutputCheckRequest } from '../../src/application/check-output.js';
import { frameSpans } from '../../src/domain/frame-spans.js';
import { ffmpegPresent, ffmpegSync, makeTempDir, toolDeps } from './ffmpeg-env.js';

/* Synthetic 360×640 reels at 30 fps, lossless (ffv1 + pcm) so frozen frames are exact. */
const RATE = { num: 30, den: 1 };
const SIZE = { width: 360, height: 640 };
const moving = (seconds: number): string =>
  `testsrc2=s=360x640:r=30:d=${String(seconds)},format=yuv420p`;
const tone = (seconds: number): string => `sine=f=440:r=48000:d=${String(seconds)}`;

function plan(segments: readonly [number, number][]) {
  const timeline = segments.map(([start, end]) => ({
    sourceStartMs: start,
    sourceEndMs: end,
    outputStartMs: 0,
  }));
  return frameSpans(timeline, { rate: RATE, sampleRate: 48_000 });
}

function request(reelPath: string, over: Partial<OutputCheckRequest> = {}): OutputCheckRequest {
  return {
    reelPath,
    size: SIZE,
    rate: RATE,
    plan: plan([[0, 6000]]),
    sourcePath: reelPath,
    sourceHasAudio: true,
    hasMusic: false,
    ...over,
  };
}

const codes = async (req: OutputCheckRequest): Promise<string[]> =>
  (await checkOutput(toolDeps(), req)).map((w) => w.code);

describe.skipIf(!ffmpegPresent)('checkOutput on real files', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;
  const path = (name: string): string => join(temp.dir, name);

  beforeAll(async () => {
    temp = await makeTempDir();
  });

  afterAll(async () => {
    await temp.cleanup();
  });

  it('a clean moving picture with steady sound has no warnings', async () => {
    const reel = path('clean.mkv');
    ffmpegSync(
      ['-f', 'lavfi', '-i', moving(6), '-f', 'lavfi', '-i', tone(6)].concat([
        '-c:v',
        'ffv1',
        '-c:a',
        'pcm_s16le',
        '-shortest',
        reel,
      ]),
    );
    expect(await codes(request(reel))).toEqual([]);
  });

  it('a black lead-in, a frozen stretch and a silent tail are each reported', async () => {
    const reel = path('broken.mkv');
    // 0.5 s black, 2.5 s moving, 2 s held on one frame, 1.5 s moving; tone for 4.5 s, then silence.
    const video = [
      `color=c=black:s=360x640:r=30:d=0.5,format=yuv420p[b]`,
      `${moving(2.5)}[m1]`,
      `${moving(1)},trim=end_frame=1,tpad=stop_mode=clone:stop_duration=2[f]`,
      `${moving(1.5)}[m2]`,
      '[b][m1][f][m2]concat=n=4:v=1:a=0[v]',
      `${tone(4.5)},apad=whole_dur=6.5[a]`,
    ].join(';');
    ffmpegSync(
      ['-filter_complex', video, '-map', '[v]', '-map', '[a]'].concat([
        '-c:v',
        'ffv1',
        '-c:a',
        'pcm_s16le',
        reel,
      ]),
    );
    expect(await codes(request(reel, { plan: plan([[0, 6500]]) }))).toEqual([
      'OUTPUT_BLACK_LEAD',
      'OUTPUT_FROZEN',
      'OUTPUT_SILENCE',
    ]);
  });

  it('flat bars around a landscape picture are reported', async () => {
    const reel = path('barred.mkv');
    const video = 'testsrc2=s=360x202:r=30:d=6,pad=360:640:0:219:black,format=yuv420p';
    ffmpegSync(
      ['-f', 'lavfi', '-i', video, '-f', 'lavfi', '-i', tone(6)].concat([
        '-c:v',
        'ffv1',
        '-c:a',
        'pcm_s16le',
        '-shortest',
        reel,
      ]),
    );
    expect(await codes(request(reel))).toEqual(['OUTPUT_LETTERBOX']);
  });

  it('a cut through steady sound is in sound; a cut in a pause is not', async () => {
    const reel = path('cut-reel.mkv');
    ffmpegSync(
      ['-f', 'lavfi', '-i', moving(4), '-f', 'lavfi', '-i', tone(4)].concat([
        '-c:v',
        'ffv1',
        '-c:a',
        'pcm_s16le',
        '-shortest',
        reel,
      ]),
    );
    // Source: tone 0–2 s, silence 2–3 s, tone 3–6 s.
    const source = path('source.wav');
    const audio = `${tone(2)},apad=pad_dur=1[a];${tone(3)}[b];[a][b]concat=n=2:v=0:a=1[o]`;
    ffmpegSync(['-filter_complex', audio, '-map', '[o]', source]);
    const throughTone = plan([
      [0, 1000],
      [4000, 6000],
    ]);
    const inPause = plan([
      [0, 2200],
      [2800, 4000],
    ]);
    const base = { sourcePath: source };
    expect(await codes(request(reel, { ...base, plan: throughTone }))).toEqual(['CUT_IN_SOUND']);
    expect(await codes(request(reel, { ...base, plan: inPause }))).toEqual([]);
  });
});
