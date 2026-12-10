import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Sfx, Timeline } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFolderAssetLibrary } from '../../src/adapters/folder-asset-library.adapter.js';
import { encodeSourceReel } from '../../src/application/encode-source-reel.js';
import { openReelEncoder } from '../../src/application/open-reel-encoder.js';
import { openSourceFrames } from '../../src/application/open-source-frames.js';
import type { SourceReelWarning } from '../../src/application/encode-source-reel.js';
import { filter, FilterGraphBuilder } from '../../src/domain/filter-graph.js';
import {
  ffmpegBytes,
  ffmpegPresent,
  ffmpegSync,
  lavfi,
  makeTempDir,
  measureEbur128,
} from './ffmpeg-env.js';
import { analysisOf, keepRender, reelDeps } from './reel-fixtures.js';

const rate = { num: 30000, den: 1001 };
const SECONDS = 12;

/** Quiet pink-noise "syllables" (≈ −40 LUFS): loudnorm must raise the mix a lot. */
const speechy = new FilterGraphBuilder()
  .chain({
    filters: [
      filter('anoisesrc', { c: 'pink', a: 0.05, d: SECONDS, r: 48000, seed: 7 }),
      filter('volume', { volume: '0.3+0.7*abs(sin(2*PI*2.5*t))', eval: 'frame' }),
    ],
  })
  .build();
const picture = lavfi('color', { c: '0x406080', s: '640x360', r: '30000/1001', d: SECONDS });

// Keep 0–4 s and 6–12 s: source 7000 ms plays at output 5000 ms.
const timeline: Timeline = {
  durationMs: 10_000,
  segments: [
    { sourceStartMs: 0, sourceEndMs: 4000, outputStartMs: 0 },
    { sourceStartMs: 6000, sourceEndMs: 12_000, outputStartMs: 4000 },
  ],
  words: [],
};

const sfx = (id: string, trackId: string, at: number | [number, number]): Sfx => {
  const [atMs, gainDb] = typeof at === 'number' ? [at, -6] : at;
  return { id, trackId, atMs, gainDb };
};

const PLAN_SFX: readonly Sfx[] = [
  sfx('fx-whoosh', 'whoosh', [1000, 0]),
  sfx('fx-click', 'click', 2500),
  sfx('fx-in-cut', 'pop', 5000),
  sfx('fx-ding', 'ding', [7000, 0]),
  sfx('fx-typo', 'woosh', 9000),
];

function makeClip(path: string, audio: string | undefined): void {
  ffmpegSync([
    ...['-f', 'lavfi', '-i', picture],
    ...(audio === undefined ? [] : ['-f', 'lavfi', '-i', audio, '-c:a', 'pcm_s16le']),
    ...['-c:v', 'ffv1', path],
  ]);
}

/** Output time (ms) of the first audio sample above a tenth of the loudest one. */
function onsetMs(path: string): number {
  const bytes = ffmpegBytes(['-i', path, '-map', '0:a:0', '-ac', '1', '-f', 'f32le', '-']);
  const samples = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  const peak = samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
  const first = samples.findIndex((v) => Math.abs(v) > peak / 10);
  return (first * 1000) / 48000;
}

describe.skipIf(!ffmpegPresent)('sound effects in the mix (real ffmpeg + VideoToolbox)', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;
  let speech: string;
  let music: string;

  beforeAll(async () => {
    temp = await makeTempDir();
    speech = join(temp.dir, 'speech.mkv');
    makeClip(speech, speechy);
    music = join(temp.dir, 'music.wav');
    const chord = '0.2*sin(2*PI*220*t)+0.15*sin(2*PI*277*t)+0.12*sin(2*PI*330*t)';
    ffmpegSync([
      '-f',
      'lavfi',
      '-i',
      lavfi('aevalsrc', { exprs: `${chord}|${chord}`, s: 48000, d: 20 }),
      music,
    ]);
  });

  afterAll(async () => {
    await temp.cleanup();
  });

  it('mixes SFX over ducked music and still meets -14 LUFS / -1 dBTP', async () => {
    const outPath = join(temp.dir, 'sfx-reel.mp4');
    const warnings: SourceReelWarning[] = [];
    const result = await encodeSourceReel(reelDeps(), {
      sourcePath: speech,
      frameRate: rate,
      timeline,
      outPath,
      music: { path: music, fit: 'loop', gainDb: -6, fadeOutMs: 1500, duckDb: 12 },
      sfx: PLAN_SFX,
      onWarning: (warning) => warnings.push(warning),
    });
    if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
    // Output QA findings on the synthetic tone clip come after the reel is written.
    expect(warnings.map((w) => w.code).slice(0, 2)).toEqual(['SFX_UNKNOWN', 'SFX_CUT']);
    expect(warnings[0]?.message).toContain('Did you mean "whoosh"?');
    const loudness = measureEbur128(outPath);
    console.info(
      `[encode] speech + ducked music + 3 SFX: I=${String(loudness.integratedLufs)} LUFS ` +
        `TP=${String(loudness.truePeakDbtp)} dBTP (pass-1 input I=${String(result.value.loudness.inputI)} ` +
        `TP=${String(result.value.loudness.inputTp)})`,
    );
    expect(loudness.integratedLufs).toBeGreaterThanOrEqual(-15);
    expect(loudness.integratedLufs).toBeLessThanOrEqual(-13);
    expect(loudness.truePeakDbtp).toBeLessThanOrEqual(-1);
    keepRender(outPath, 'sfx-reel', 5);
  });

  it('plays a sound at its source time mapped through the cuts', async () => {
    const mute = join(temp.dir, 'mute.mkv');
    makeClip(mute, undefined);
    const outPath = join(temp.dir, 'click-at-7000.mp4');
    const result = await encodeSourceReel(reelDeps(), {
      sourcePath: mute,
      frameRate: rate,
      timeline,
      outPath,
      sfx: [sfx('only', 'click', 7000)],
    });
    if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
    const onset = onsetMs(outPath);
    console.info(
      `[encode] click at source 7000 ms → output onset ${onset.toFixed(1)} ms (want 5000)`,
    );
    expect(Math.abs(onset - 5000)).toBeLessThan(10);
  });

  it('frame mode mixes SFX the same way and leaves out a missing file with a warning', async () => {
    const dir = mkdtempSync(join(temp.dir, 'assets-'));
    mkdirSync(join(dir, 'sfx'));
    const index = { version: 1, assets: [{ id: 'gone', file: 'gone.wav' }] };
    writeFileSync(join(dir, 'sfx', 'index.json'), JSON.stringify(index));
    const deps = reelDeps(createFolderAssetLibrary(dir));
    const analysis = analysisOf(speech, {
      width: 640,
      height: 360,
      seconds: SECONDS,
      hasAudio: true,
      rate,
    });
    const warnings: { readonly code: string }[] = [];
    const outPath = join(temp.dir, 'frames-missing-sfx.mp4');
    const sink = await openReelEncoder(deps, {
      analysis,
      timeline,
      outPath,
      canvas: '16:9',
      sfx: [sfx('lost', 'gone', 1000)],
      onWarning: (warning) => warnings.push(warning),
    });
    const source = openSourceFrames(deps, { analysis, timeline, canvas: '16:9' });
    if (!sink.ok || !source.ok) throw new Error('open failed');
    expect(warnings.map((w) => w.code)).toEqual(['SFX_MISSING']);
    for await (const frame of source.value.frames()) await sink.value.write(frame.data);
    const closed = await sink.value.close();
    expect(closed.ok).toBe(true);
    const loudness = measureEbur128(outPath);
    expect(loudness.integratedLufs).toBeGreaterThanOrEqual(-15);
    expect(loudness.truePeakDbtp).toBeLessThanOrEqual(-1);
  });
});
