import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { musicPaths, type MusicReceipt } from '../application/music-paths.js';
import { musicNotInstalled } from '../domain/music-assets.js';
import {
  findMusicTrack,
  parseMusicCatalog,
  type MusicCatalog,
  type MusicProcessing,
  type MusicTrack,
} from '../domain/music-catalog.js';
import type { MusicLibrary, MusicTrackStatus } from '../ports/music-library.port.js';
import { BUNDLED_ASSETS_DIR } from './folder-asset-library.adapter.js';

/** The committed catalogue: metadata, sources and the cut recipe; never the audio. */
export const MUSIC_INDEX_PATH = join(BUNDLED_ASSETS_DIR, 'music', 'index.json');

export interface FolderMusicLibraryOptions {
  /**
   * The asset store's music folder (`<assets>/music`, assets being REELSMITH_ASSETS_DIR or the
   * per-OS folder from platform's defaultAssetsDir).
   */
  readonly musicDir: string;
  /** Defaults to the committed catalogue. */
  readonly indexPath?: string;
}

/** The committed catalogue, or MUSIC_INDEX_UNREADABLE. */
export function readMusicCatalog(indexPath = MUSIC_INDEX_PATH): Result<MusicCatalog, EngineError> {
  try {
    return parseMusicCatalog(readFileSync(indexPath, 'utf8'));
  } catch {
    return err(
      engineError(
        'MUSIC_INDEX_UNREADABLE',
        `The music index ${indexPath} cannot be read.`,
        'Reinstall Reelsmith; packages/encode/assets/music/index.json ships with it.',
      ),
    );
  }
}

/** Installed means the processed file and its receipt exist, made from today's original. */
export function isMusicInstalled(
  paths: { processed: string; receipt: string },
  track: MusicTrack,
): boolean {
  if (!existsSync(paths.processed) || !existsSync(paths.receipt)) return false;
  try {
    const receipt = JSON.parse(readFileSync(paths.receipt, 'utf8')) as Partial<MusicReceipt>;
    return receipt.sourceSha256 === track.source.sha256;
  } catch {
    return false;
  }
}

function status(
  musicDir: string,
  processing: MusicProcessing,
  track: MusicTrack,
): MusicTrackStatus {
  const paths = musicPaths(musicDir, { track, processing });
  return { track, installed: isMusicInstalled(paths, track), path: paths.processed };
}

/**
 * MusicLibrary over the committed catalogue and an assets folder. The index is read once;
 * installed state is checked on every call, so an install_assets run shows up at once.
 */
export function createFolderMusicLibrary(options: FolderMusicLibraryOptions): MusicLibrary {
  let cached: Result<MusicCatalog, EngineError> | undefined;
  const catalog = (): Result<MusicCatalog, EngineError> => {
    cached ??= readMusicCatalog(options.indexPath);
    return cached;
  };
  return {
    catalog,
    list: () => {
      const read = catalog();
      if (!read.ok) return read;
      const { processing, tracks } = read.value;
      return ok(tracks.map((track) => status(options.musicDir, processing, track)));
    },
    trackPath: (trackId) => {
      const read = catalog();
      if (!read.ok) return read;
      const track = findMusicTrack(read.value, trackId);
      if (!track.ok) return track;
      const found = status(options.musicDir, read.value.processing, track.value);
      return found.installed ? ok(found.path) : err(musicNotInstalled(track.value));
    },
  };
}
