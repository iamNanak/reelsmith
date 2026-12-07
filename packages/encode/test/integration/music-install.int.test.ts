import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFolderMusicLibrary } from '../../src/adapters/folder-music-library.adapter.js';
import {
  createNodeMusicFiles,
  fetchOriginalOverHttp,
} from '../../src/adapters/node-music-store.adapter.js';
import { installMusicTrack } from '../../src/application/install-music.js';
import type { MusicProcessing, MusicTrack } from '../../src/domain/music-catalog.js';
import {
  ffmpegPresent,
  ffmpegSync,
  ffprobeJson,
  lavfi,
  makeTempDir,
  measureEbur128,
  toolDeps,
} from './ffmpeg-env.js';

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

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

function trackFor(source: { url: string; mirror: string; sha: string; bytes: number }): MusicTrack {
  return {
    id: 'test-tone',
    title: 'Test tone',
    author: 'Reelsmith tests',
    moods: ['chill'],
    bpm: 120,
    bpmAlternatives: [],
    tempoConfidence: 0.9,
    energy: 'low',
    vocals: false,
    durationMs: 10_000,
    note: 'A loud 44.1 kHz mono tone.',
    source: {
      pageUrl: 'https://example.org/test-tone',
      downloadUrl: source.url,
      mirrorUrl: source.mirror,
      licence: 'CC0-1.0',
      licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
      licenceProof: 'made by the test',
      retrieved: '2026-12-07',
      sha256: source.sha,
      bytes: source.bytes,
      extension: '.wav',
    },
    // A 4 s loop played three times, from 1.5 s into the loop.
    cut: { startMs: 1500, repeat: 3, fadeInMs: 200, fadeOutMs: 1000 },
  };
}

describe.skipIf(!ffmpegPresent)('music:fetch pipeline (download, check, process, verify)', () => {
  let dir = '';
  let cleanup: () => Promise<void> = () => Promise.resolve();
  let server: Server;
  let base = '';
  let original = new Uint8Array();

  beforeAll(async () => {
    ({ dir, cleanup } = await makeTempDir());
    const tone = lavfi('aevalsrc', { exprs: '0.9*sin(2*PI*330*t)', s: 44100, d: 4 });
    ffmpegSync([
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      tone,
      '-ac',
      '1',
      '-c:a',
      'pcm_s16le',
      join(dir, 'tone.wav'),
    ]);
    original = new Uint8Array(readFileSync(join(dir, 'tone.wav')));
    server = createServer((req, res) => {
      if (req.url === '/tone.wav') res.end(original);
      else if (req.url === '/changed.wav') res.end(original.slice(1));
      else res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await cleanup();
  });

  it('falls back to the mirror, and refuses bytes whose sha256 does not match', async () => {
    const target = join(dir, 'fetched.wav');
    const sha = sha256(original);
    const urls = [`${base}/gone.wav`, `${base}/tone.wav`];
    expect(await fetchOriginalOverHttp({ urls, sha256: sha, target })).toEqual({
      ok: true,
      value: undefined,
    });
    expect(sha256(readFileSync(target))).toBe(sha);
    const changed = await fetchOriginalOverHttp({
      urls: [`${base}/changed.wav`],
      sha256: sha,
      target: join(dir, 'changed.wav'),
    });
    expect(!changed.ok && changed.error.code).toBe('CHECKSUM_MISMATCH');
    expect(existsSync(join(dir, 'changed.wav'))).toBe(false);
    const down = await fetchOriginalOverHttp({
      urls: [`${base}/gone.wav`],
      sha256: sha,
      target: join(dir, 'x.wav'),
    });
    expect(!down.ok && down.error.code).toBe('DOWNLOAD_FAILED');
  });

  it('installs a track: exact length, target loudness, under the peak ceiling, then listed as installed', async () => {
    const assetsDir = join(dir, 'assets');
    const track = trackFor({
      url: `${base}/gone.wav`,
      mirror: `${base}/tone.wav`,
      sha: sha256(original),
      bytes: original.length,
    });
    const deps = {
      ...toolDeps(),
      fetchOriginal: fetchOriginalOverHttp,
      files: createNodeMusicFiles(),
    };
    const installed = await installMusicTrack(deps, { track, processing, assetsDir });
    if (!installed.ok) throw new Error(installed.error.message);
    const { path, receipt } = installed.value;
    expect(path).toBe(join(assetsDir, 'music', 'test-tone.flac'));
    expect(existsSync(`${path}.part`)).toBe(false);
    const probe = ffprobeJson(path) as {
      streams: { codec_name: string; sample_rate: string; channels: number }[];
      format: { duration: string };
    };
    expect(probe.streams[0]).toMatchObject({
      codec_name: 'flac',
      sample_rate: '48000',
      channels: 2,
    });
    expect(Math.abs(Number(probe.format.duration) * 1000 - 10_000)).toBeLessThanOrEqual(5);
    const loud = measureEbur128(path);
    expect(Math.abs(loud.integratedLufs - receipt.integratedLufs)).toBeLessThan(0.5);
    expect(receipt.integratedLufs).toBeGreaterThan(-19);
    expect(receipt.truePeakDb).toBeLessThanOrEqual(-1.4);
    expect(receipt.sourceSha256).toBe(track.source.sha256);

    const indexPath = join(dir, 'index.json');
    writeFileSync(indexPath, JSON.stringify({ version: 1, processing, tracks: [track] }));
    const library = createFolderMusicLibrary({ assetsDir, indexPath });
    expect(library.trackPath('test-tone')).toEqual({ ok: true, value: path });
  });
});
