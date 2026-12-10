import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { createNodeAssetStore } from '@reelsmith/platform';
import { ok } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFolderMusicLibrary } from '../../src/adapters/folder-music-library.adapter.js';
import { createMusicFinisher } from '../../src/adapters/music-finisher.adapter.js';
import { musicAssetManifest } from '../../src/domain/music-assets.js';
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
    firstBeatMs: 0,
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

describe.skipIf(!ffmpegPresent)(
  'music through the asset store (download, check, process, verify)',
  () => {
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
        else if (req.url === '/changed.wav')
          res.end(original.map((b, i) => (i === 100 ? b ^ 1 : b)));
        else res.writeHead(404).end();
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    });

    afterAll(async () => {
      await new Promise((resolve) => server.close(resolve));
      await cleanup();
    });

    function storeFor(track: MusicTrack, root: string) {
      const catalog = { version: 1 as const, processing, tracks: [track] };
      const tools = () => Promise.resolve(ok(toolDeps()));
      return createNodeAssetStore({
        manifests: [musicAssetManifest(catalog)],
        root,
        finishers: { music: createMusicFinisher({ catalog, tools }) },
      });
    }

    it('falls back to the mirror, and refuses bytes whose sha256 does not match', async () => {
      const sha = sha256(original);
      const bytes = original.length;
      const changed = trackFor({
        url: `${base}/changed.wav`,
        mirror: `${base}/changed.wav`,
        sha,
        bytes,
      });
      const refused = await storeFor(changed, join(dir, 'a')).ensure(['music:test-tone']);
      expect(!refused.ok && refused.error.code).toBe('ASSET_CHECKSUM');
      expect(existsSync(join(dir, 'a', 'music', 'originals', 'test-tone.wav'))).toBe(false);
      const gone = trackFor({ url: `${base}/gone.wav`, mirror: `${base}/gone2.wav`, sha, bytes });
      const down = await storeFor(gone, join(dir, 'b')).ensure(['music:test-tone']);
      expect(!down.ok && down.error.code).toBe('ASSET_DOWNLOAD_FAILED');
    });

    it('installs a track: exact length, target loudness, under the peak ceiling, then listed as installed', async () => {
      const root = join(dir, 'assets');
      const track = trackFor({
        url: `${base}/gone.wav`,
        mirror: `${base}/tone.wav`,
        sha: sha256(original),
        bytes: original.length,
      });
      const store = storeFor(track, root);
      const installed = await store.ensure(['music:test-tone']);
      if (!installed.ok) throw new Error(installed.error.message);
      const path = join(root, 'music', 'test-tone.flac');
      expect(existsSync(`${path}.part`)).toBe(false);
      const receipt = JSON.parse(readFileSync(join(root, 'music', 'test-tone.json'), 'utf8')) as {
        integratedLufs: number;
        truePeakDb: number;
        sourceSha256: string;
      };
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
      expect((await store.list('music'))[0]?.state).toBe('installed');

      const indexPath = join(dir, 'index.json');
      writeFileSync(indexPath, JSON.stringify({ version: 1, processing, tracks: [track] }));
      const library = createFolderMusicLibrary({ musicDir: join(root, 'music'), indexPath });
      expect(library.trackPath('test-tone')).toEqual({ ok: true, value: path });
    });
  },
);
