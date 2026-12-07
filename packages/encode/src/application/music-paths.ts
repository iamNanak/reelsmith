import { join } from 'node:path';
import type { MusicProcessing, MusicTrack } from '../domain/music-catalog.js';

/**
 * Where a track lives in the music folder (`<assets>/music`, the asset store's music kind):
 *   originals/<id><ext>   the download, checked by sha256 (by the asset store)
 *   <id>.flac             the processed track the mix reads
 *   <id>.json             written last, after the processed file passed its checks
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
  musicDir: string,
  entry: { readonly track: MusicTrack; readonly processing: MusicProcessing },
): MusicPaths {
  const { track, processing } = entry;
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
