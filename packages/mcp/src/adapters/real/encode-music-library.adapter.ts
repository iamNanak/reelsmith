import { musicInstallCall, type MusicLibrary as EncodeMusicLibrary } from '@reelsmith/encode';
import type { MusicLibrary, MusicTrackInfo } from '../../ports/catalog.port.js';

/**
 * MusicLibrary over encode's music catalogue: every CC0 track in the committed index, each
 * marked installed or not. An unreadable index lists nothing (plan_edit then says no track
 * is available); render reports the index error itself.
 */
export function createEncodeMusicLibrary(library: EncodeMusicLibrary): MusicLibrary {
  return {
    listTracks: () => {
      const listed = library.list();
      if (!listed.ok) return Promise.resolve([]);
      return Promise.resolve(
        listed.value.map(({ track, installed }): MusicTrackInfo => ({
          id: track.id,
          title: track.title,
          moods: track.moods,
          bpm: track.bpm,
          firstBeatMs: track.firstBeatMs,
          ...(track.beatStrength === undefined ? {} : { beatStrength: track.beatStrength }),
          durationMs: track.durationMs,
          installed,
          sizeBytes: track.source.bytes,
        })),
      );
    },
    installCall: musicInstallCall,
  };
}
