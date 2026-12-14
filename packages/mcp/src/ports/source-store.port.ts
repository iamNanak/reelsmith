import type { EngineError, Result } from '@reelsmith/schema';
import type { SourceRange } from '../domain/time-range.js';

/** What is written beside a downloaded video, as `<file>.json`. */
export interface SourceSidecar {
  readonly url: string;
  readonly videoId: string;
  readonly title: string;
  readonly channel: string;
  readonly licence?: string;
  readonly range?: SourceRange;
  /** ISO 8601. */
  readonly downloadedAt: string;
  readonly ytDlpVersion: string;
}

export interface SourceFile {
  readonly path: string;
  readonly sidecar: SourceSidecar;
}

/** Where downloaded videos live: `<home>/sources/youtube`, with temp folders under `.work`. */
export interface SourceStore {
  /** `<REELSMITH_HOME>`, whose free space the download needs. */
  readonly homeDir: string;
  /**
   * A kept download: only when both the video and its sidecar exist and the sidecar's videoId is
   * exactly `videoId` (a case-insensitive disk finds `abc.mp4` for `ABC.mp4` too).
   */
  find(fileName: string, videoId: string): Promise<SourceFile | undefined>;
  /** The (created) folder a download of this key writes into; kept for resuming. */
  tempDir(key: string): Promise<string>;
  /**
   * Moves the finished file into the sources folder and writes its sidecar. Never overwrites:
   * DOWNLOAD_FAILED when another file already has that name.
   */
  commit(req: {
    tempFile: string;
    fileName: string;
    sidecar: SourceSidecar;
  }): Promise<Result<string, EngineError>>;
  /** Deletes a key's temp folder. May throw (a Windows file still held open); callers catch. */
  removeTemp(key: string): Promise<void>;
  /** Best effort: deletes temp folders not modified for `maxAgeMs`. Never throws. */
  removeStaleTemps(maxAgeMs: number): Promise<void>;
}
