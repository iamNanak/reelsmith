import type { Result } from '@reelsmith/schema';
import type { AssetError } from '../domain/asset-index.js';

/**
 * Looks up encode's owned assets by id: colour LUTs (`grade.lutId`) and sound effects
 * (`audio.sfx[].trackId`). Answers synchronously from a small index, so `openSourceFrames`
 * can stay synchronous.
 */
/** A sound effect's file and what its index says about it. */
export interface SoundAsset {
  readonly path: string;
  readonly category?: string;
  /** Peak of one channel once the reel mix upmixes it to stereo, dBFS. */
  readonly mixPeakDb?: number;
  /** K-weighted loudness of its active part, LUFS. */
  readonly activeLufs?: number;
}

export interface AssetLibrary {
  /** Absolute path of the `.cube` file. LUT_UNKNOWN, LUT_MISSING or ASSETS_UNREADABLE. */
  lutPath(lutId: string): Result<string, AssetError>;
  /**
   * The sound's absolute path plus its category and peak, for levelling it under the voice.
   * SFX_UNKNOWN, SFX_MISSING or ASSETS_UNREADABLE.
   */
  sound(trackId: string): Result<SoundAsset, AssetError>;
}
