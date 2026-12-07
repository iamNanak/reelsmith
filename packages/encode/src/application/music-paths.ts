import { join } from 'node:path';
import type { MusicProcessing, MusicTrack } from '../domain/music-catalog.js';

/**
 * Where a track lives under the assets folder (REELSMITH_ASSETS_DIR, else the repo's
 * gitignored `assets-cache/`):
 *   music/originals/<id><ext>   the download, checked by sha256
 *   music/<id>.flac             the processed track the mix reads
 *   music/<id>.json             written last, after the processed file passed its checks
 */
export interface MusicPaths {
  readonly originalsDir: string;
  readonly musicDir: string;
  readonly original: string;
  readonly processed: string;
  readonly part: string;
  readonly receipt: string;
}

export function musicPaths(
  assetsDir: string,
  entry: { readonly track: MusicTrack; readonly processing: MusicProcessing },
): MusicPaths {
  const { track, processing } = entry;
  const musicDir = join(assetsDir, 'music');
  const originalsDir = join(musicDir, 'originals');
  const processed = join(musicDir, `${track.id}${processing.extension}`);
  return {
    originalsDir,
    musicDir,
    original: join(originalsDir, `${track.id}${track.source.extension}`),
    processed,
    part: `${processed}.part`,
    receipt: join(musicDir, `${track.id}.json`),
  };
}

/** What `music/<id>.json` records once a track is installed. */
export interface MusicReceipt {
  readonly id: string;
  /** The original it was made from; a catalogue change to the sha makes the track stale. */
  readonly sourceSha256: string;
  readonly gainDb: number;
  readonly durationMs: number;
  readonly integratedLufs: number;
  readonly truePeakDb: number;
}
