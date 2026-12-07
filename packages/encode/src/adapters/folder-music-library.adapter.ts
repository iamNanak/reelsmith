import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { musicPaths, type MusicReceipt } from '../application/music-paths.js';
import {
  findMusicTrack,
  musicNotInstalled,
  parseMusicCatalog,
  type MusicCatalog,
  type MusicProcessing,
  type MusicTrack,
} from '../domain/music-catalog.js';
import type { MusicLibrary, MusicTrackStatus } from '../ports/music-library.port.js';
import { BUNDLED_ASSETS_DIR } from './folder-asset-library.adapter.js';

/** The committed catalogue: metadata, sources and the cut recipe; never the audio. */
export const MUSIC_INDEX_PATH = join(BUNDLED_ASSETS_DIR, 'music', 'index.json');

/** The repo's gitignored `assets-cache/` (four levels up from src/adapters or dist/adapters). */
const REPO_ASSETS_CACHE = fileURLToPath(new URL('../../../../assets-cache', import.meta.url));

/** Where downloaded assets go: REELSMITH_ASSETS_DIR, else the repo's `assets-cache/` (dev). */
export function assetsDirFrom(env: Readonly<Record<string, string | undefined>>): string {
  const fromEnv = env['REELSMITH_ASSETS_DIR'];
  return fromEnv !== undefined && fromEnv.trim() !== '' ? resolve(fromEnv) : REPO_ASSETS_CACHE;
}

export interface FolderMusicLibraryOptions {
  /** Where tracks are installed (see assetsDirFrom). */
  readonly assetsDir: string;
  /** Defaults to the committed catalogue. */
  readonly indexPath?: string;
}

function readCatalog(indexPath: string): Result<MusicCatalog, EngineError> {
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
function isInstalled(paths: { processed: string; receipt: string }, track: MusicTrack): boolean {
  if (!existsSync(paths.processed) || !existsSync(paths.receipt)) return false;
  try {
    const receipt = JSON.parse(readFileSync(paths.receipt, 'utf8')) as Partial<MusicReceipt>;
    return receipt.sourceSha256 === track.source.sha256;
  } catch {
    return false;
  }
}

function status(
  assetsDir: string,
  processing: MusicProcessing,
  track: MusicTrack,
): MusicTrackStatus {
  const paths = musicPaths(assetsDir, { track, processing });
  return { track, installed: isInstalled(paths, track), path: paths.processed };
}

/**
 * MusicLibrary over the committed catalogue and an assets folder. The index is read once;
 * installed state is checked on every call, so a `music:fetch` run shows up at once.
 */
export function createFolderMusicLibrary(options: FolderMusicLibraryOptions): MusicLibrary {
  let cached: Result<MusicCatalog, EngineError> | undefined;
  const catalog = (): Result<MusicCatalog, EngineError> => {
    cached ??= readCatalog(options.indexPath ?? MUSIC_INDEX_PATH);
    return cached;
  };
  return {
    catalog,
    list: () => {
      const read = catalog();
      if (!read.ok) return read;
      const { processing, tracks } = read.value;
      return ok(tracks.map((track) => status(options.assetsDir, processing, track)));
    },
    trackPath: (trackId) => {
      const read = catalog();
      if (!read.ok) return read;
      const track = findMusicTrack(read.value, trackId);
      if (!track.ok) return track;
      const found = status(options.assetsDir, read.value.processing, track.value);
      return found.installed ? ok(found.path) : err(musicNotInstalled(trackId));
    },
  };
}
