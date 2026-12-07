import type { EngineError, Result } from '@reelsmith/schema';
import type { MusicCatalog, MusicTrack } from '../domain/music-catalog.js';

/** One catalogue track and whether this machine has it. */
export interface MusicTrackStatus {
  readonly track: MusicTrack;
  readonly installed: boolean;
  /** Where the processed track is (or will be, once fetched). */
  readonly path: string;
}

/**
 * The music catalogue plus what is installed. Answers synchronously from the small index
 * and a few `stat`s, like the LUT/SFX AssetLibrary.
 */
export interface MusicLibrary {
  /** The parsed catalogue, or MUSIC_INDEX_UNREADABLE. */
  catalog(): Result<MusicCatalog, EngineError>;
  /** Every catalogue track, installed or not, in catalogue order. */
  list(): Result<MusicTrackStatus[], EngineError>;
  /** The processed file: MUSIC_TRACK_NOT_FOUND (with did-you-mean) or ASSET_NOT_INSTALLED. */
  trackPath(trackId: string): Result<string, EngineError>;
}
