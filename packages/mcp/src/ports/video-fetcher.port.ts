import type { EngineError, Result } from '@reelsmith/schema';
import type { SourceRange } from '../domain/time-range.js';
import type { VideoInfo } from '../domain/video-probe.js';

/** The user's own downloader and the helpers it can use. */
export interface FetcherTools {
  readonly program: string;
  readonly version: string;
  readonly ffmpeg?: string;
  readonly deno?: string;
}

export interface DownloadProgress {
  readonly stage: 'downloading' | 'merging';
  /** 0 to 95 while downloading; absent when the downloader gives no byte counts. */
  readonly percent?: number;
}

export interface VideoDownloadRequest {
  readonly url: string;
  readonly videoId: string;
  /** yt-dlp writes `<videoId>.<ext>` here. Caller-owned: partial files are left for a resume. */
  readonly folder: string;
  readonly range?: SourceRange;
  /** The probe's estimate, used to turn byte counts into a percent. */
  readonly expectedBytes?: number;
}

export interface VideoDownloadResult {
  readonly path: string;
  /** True when ffmpeg was missing and a single (lower-quality) file was taken. */
  readonly lowQuality: boolean;
}

/** Reads and downloads one video from a link, with a downloader the user installed. */
export interface VideoFetcher {
  available(): Promise<Result<FetcherTools, EngineError>>;
  probe(url: string, opts?: { signal?: AbortSignal }): Promise<Result<VideoInfo, EngineError>>;
  download(
    req: VideoDownloadRequest,
    opts?: { signal?: AbortSignal; onProgress?: (p: DownloadProgress) => void },
  ): Promise<Result<VideoDownloadResult, EngineError>>;
}
