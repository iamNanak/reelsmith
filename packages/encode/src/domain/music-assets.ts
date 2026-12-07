import { formatBytes, installCall, type AssetEntry, type AssetManifest } from '@reelsmith/platform';
import { engineError, type EngineError } from '@reelsmith/schema';
import type { MusicCatalog, MusicTrack } from './music-catalog.js';

/**
 * The music catalogue as the shared asset store's `music` kind. The store downloads and checks
 * each track's original (source URL, then the pinned mirror) into `<assets>/music/originals/`;
 * the music finisher then cuts and normalises it into `<assets>/music/<id>.flac`.
 */
export const MUSIC_KIND = 'music';

export function musicAssetId(trackId: string): string {
  return `${MUSIC_KIND}:${trackId}`;
}

/** The catalogue track id of a `music:<id>` asset id. */
export function musicTrackIdOf(assetId: string): string {
  return assetId.slice(MUSIC_KIND.length + 1);
}

/** Where the store saves the original, relative to the music folder. */
export function musicOriginalPath(track: MusicTrack): string {
  return `originals/${track.id}${track.source.extension}`;
}

function musicEntry(track: MusicTrack): AssetEntry {
  const { source } = track;
  return {
    id: musicAssetId(track.id),
    kind: MUSIC_KIND,
    title: `${track.title} by ${track.author}`,
    licence: source.licence,
    sourcePage: source.pageUrl,
    files: [
      {
        path: musicOriginalPath(track),
        url: source.downloadUrl,
        ...(source.mirrorUrl === undefined ? {} : { mirrors: [source.mirrorUrl] }),
        sha256: source.sha256,
        size: source.bytes,
      },
    ],
  };
}

export function musicAssetManifest(catalog: MusicCatalog): AssetManifest {
  return { kind: MUSIC_KIND, dir: 'music', entries: catalog.tracks.map(musicEntry) };
}

/** The install_assets call that fetches these tracks (said in every music hint). */
export function musicInstallCall(trackIds: readonly string[]): string {
  return installCall(trackIds.map(musicAssetId));
}

/** The track is in the catalogue but has not been downloaded on this machine. */
export function musicNotInstalled(track: MusicTrack): EngineError {
  const size = formatBytes(track.source.bytes);
  return engineError(
    'ASSET_NOT_INSTALLED',
    `The music track "${track.id}" (${track.source.licence}) is not installed on this machine; ${size} to download.`,
    `Tell the user the size, then call ${musicInstallCall([track.id])} and try again.`,
  );
}
