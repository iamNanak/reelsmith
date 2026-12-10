import type { EngineError, Result } from '@reelsmith/schema';
import type { ClipsFile, CoverInfo } from '../domain/clip-record.js';

/**
 * Clip finder files in the analysis folder, `.work/<analysisId>/clips.json` and `covers.json`,
 * and cover images beside the reels. Every write is atomic and stays under REELSMITH_HOME.
 */
export interface ClipStore {
  /** Undefined when the clip has no saved clips yet. */
  loadClips(analysisId: string): Promise<ClipsFile | undefined>;
  saveClips(analysisId: string, file: ClipsFile): Promise<void>;
  /** The cover to make when this plan renders. */
  saveCover(req: { analysisId: string; planId: string; cover: CoverInfo }): Promise<void>;
  loadCover(req: { analysisId: string; planId: string }): Promise<CoverInfo | undefined>;
  /** PATH_OUTSIDE_HOME (nothing written) when the path is outside REELSMITH_HOME. */
  writeImage(path: string, jpeg: Uint8Array): Promise<Result<void, EngineError>>;
}
