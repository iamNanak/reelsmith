import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { defaultAssetsDir } from '@reelsmith/platform';
import { createFolderMusicLibrary } from '../../src/adapters/folder-music-library.adapter.js';
import { musicPaths } from '../../src/application/music-paths.js';
import { ffmpegPresent, ffprobeJson, measureEbur128 } from './ffmpeg-env.js';

/*
 * The catalogue's audio is never committed, so these checks run on whatever install_assets or
 * music:fetch has installed (<assets>/music: REELSMITH_ASSETS_DIR, else the per-OS folder):
 * each original that is still kept matches
 * its sha256, and each processed file decodes to its declared length and loudness. With
 * REELSMITH_NETWORK_TESTS=1 the source and mirror URLs are also checked for the right size.
 */
const musicDir = join(defaultAssetsDir(), 'music');
const library = createFolderMusicLibrary({ musicDir });
const catalog = library.catalog();
if (!catalog.ok) throw new Error(catalog.error.message);
const { processing, tracks } = catalog.value;
const listed = library.list();
const installed = listed.ok ? listed.value.filter((s) => s.installed).map((s) => s.track) : [];
const network = process.env['REELSMITH_NETWORK_TESTS'] === '1';

const sha256 = (path: string): string =>
  createHash('sha256').update(readFileSync(path)).digest('hex');

describe.skipIf(!ffmpegPresent || installed.length === 0)('installed music tracks', () => {
  it.each(installed.map((track) => [track.id, track] as const))(
    '%s: original matches its sha256; processed decodes to its length and loudness',
    (_id, track) => {
      const paths = musicPaths(musicDir, { track, processing });
      if (existsSync(paths.original)) expect(sha256(paths.original)).toBe(track.source.sha256);
      const probe = ffprobeJson(paths.processed) as {
        streams: { codec_name: string; sample_rate: string; channels: number }[];
        format: { duration: string };
      };
      expect(probe.streams[0]).toMatchObject({
        codec_name: 'flac',
        sample_rate: '48000',
        channels: 2,
      });
      const lengthMs = Number(probe.format.duration) * 1000;
      expect(Math.abs(lengthMs - track.durationMs)).toBeLessThanOrEqual(
        processing.durationToleranceMs,
      );
      const receipt = JSON.parse(readFileSync(paths.receipt, 'utf8')) as { integratedLufs: number };
      const loud = measureEbur128(paths.processed);
      expect(Math.abs(loud.integratedLufs - receipt.integratedLufs)).toBeLessThan(
        processing.loudnessToleranceLu,
      );
      expect(loud.integratedLufs).toBeLessThanOrEqual(
        processing.loudnessLufs + processing.loudnessToleranceLu,
      );
      expect(loud.truePeakDbtp).toBeLessThanOrEqual(processing.truePeakDb + 0.5);
    },
  );
});

describe.skipIf(!network)('music sources online (REELSMITH_NETWORK_TESTS=1)', () => {
  it.each(tracks.map((track) => [track.id, track] as const))(
    '%s: the source and the pinned mirror serve a file of the indexed size',
    async (_id, track) => {
      const urls = [track.source.downloadUrl, track.source.mirrorUrl ?? track.source.downloadUrl];
      for (const url of urls) {
        const response = await fetch(url, { method: 'HEAD', redirect: 'follow' });
        expect(response.ok, url).toBe(true);
        expect(Number(response.headers.get('content-length')), url).toBe(track.source.bytes);
      }
    },
  );
});
