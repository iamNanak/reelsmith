import type { EngineError, Result } from '@reelsmith/schema';
import type { ClipPlanInfo, ClipsFile } from '../domain/clip-record.js';

/**
 * Clip finder files in the analysis folder, `.work/<analysisId>/clips.json` and `clip-plans.json`,
 * and cover images beside the reels. Every write is atomic and stays under REELSMITH_HOME.
 */
export interface ClipStore {
  /** Undefined when the clip has no saved clips yet. */
  loadClips(analysisId: string): Promise<ClipsFile | undefined>;
  saveClips(analysisId: string, file: ClipsFile): Promise<void>;
  /** Which clip a plan was made from, and the cover to make when it renders. */
  savePlanInfo(req: { analysisId: string; planId: string; info: ClipPlanInfo }): Promise<void>;
  /** Undefined for a plan clip_to_plan did not make. */
  loadPlanInfo(req: { analysisId: string; planId: string }): Promise<ClipPlanInfo | undefined>;
  /** PATH_OUTSIDE_HOME (nothing written) when the path is outside REELSMITH_HOME. */
  writeImage(path: string, jpeg: Uint8Array): Promise<Result<void, EngineError>>;
}
