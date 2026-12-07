import type { Result } from '@reelsmith/schema';
import type { AssetError } from '../domain/asset-index.js';

/**
 * Looks up encode's owned assets by id: colour LUTs (`grade.lutId`) and sound effects
 * (`audio.sfx[].trackId`). Answers synchronously from a small index, so `openSourceFrames`
 * can stay synchronous.
 */
export interface AssetLibrary {
  /** Absolute path of the `.cube` file. LUT_UNKNOWN, LUT_MISSING or ASSETS_UNREADABLE. */
  lutPath(lutId: string): Result<string, AssetError>;
  /** Absolute path of the sound file. SFX_UNKNOWN, SFX_MISSING or ASSETS_UNREADABLE. */
  soundPath(trackId: string): Result<string, AssetError>;
}
