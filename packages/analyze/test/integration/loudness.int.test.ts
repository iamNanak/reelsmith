import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createNodeProcessRunner } from '@reelsmith/platform';
import {
  createFfmpegLoudnessDecoder,
  createFsLoudnessStore,
} from '../../src/adapters/loudness.adapter.js';
import { createLoudnessScanner } from '../../src/application/scan-loudness.js';
import { bin } from './env.js';

const ready = bin.ffmpeg !== undefined;
const runner = createNodeProcessRunner();
const ffmpeg = bin.ffmpeg ?? 'ffmpeg';

let work = '';
let toneFile = '';
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'reelsmith-loudness-'));
  toneFile = join(work, 'tone.wav');
  if (!ready) return;
  // 1 s of a full-scale sine, then 1 s of silence.
  const args = [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=1:sample_rate=16000',
  ];
  const pad = ['-af', 'volume=0dB,apad=pad_dur=1', '-ac', '1', toneFile];
  await runner.run({ file: ffmpeg, args: [...args, ...pad] });
});
afterAll(async () => {
  await rm(work, { recursive: true, force: true });
});

describe.skipIf(!ready)('ffmpeg loudness decoder (real)', () => {
  it('measures a tone then silence in 50 ms steps', async () => {
    const decoded = await createFfmpegLoudnessDecoder({ runner, ffmpeg }).decode({
      input: toneFile,
    });
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.value.length).toBeGreaterThanOrEqual(39);
    expect(decoded.value[5]).toBeGreaterThan(-25);
    expect(decoded.value[35]).toBeLessThan(-60);
  });

  it('says CLIP_NOT_FOUND for a missing file', async () => {
    const decoded = await createFfmpegLoudnessDecoder({ runner, ffmpeg }).decode({
      input: join(work, 'nope.wav'),
    });
    expect(decoded.ok ? 'ok' : decoded.error.code).toBe('CLIP_NOT_FOUND');
  });

  it('caches loudness.json in the folder', async () => {
    const scanner = createLoudnessScanner({
      decoder: createFfmpegLoudnessDecoder({ runner, ffmpeg }),
      store: createFsLoudnessStore(),
    });
    const scan = await scanner.scan({ input: toneFile, dir: work, durationMs: 2000 });
    expect(scan.ok).toBe(true);
    expect((await stat(join(work, 'loudness.json'))).isFile()).toBe(true);
    const again = await createLoudnessScanner({
      decoder: { decode: () => Promise.reject(new Error('should be cached')) },
      store: createFsLoudnessStore(),
    }).scan({ input: toneFile, dir: work, durationMs: 2000 });
    expect(again.ok).toBe(true);
  });
});
