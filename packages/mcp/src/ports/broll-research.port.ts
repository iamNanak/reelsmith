import type { EngineError, Result } from '@reelsmith/schema';
import type { PixelFrame } from '../domain/broll-qc-pixels.js';
import type { DownloadItem, ResearchRecord } from '../domain/broll-research.js';

/** Research records, one JSON file each. Codes: BROLL_RESEARCH_UNKNOWN, WORK_WRITE_FAILED. */
export interface ResearchStore {
  save(record: ResearchRecord): Promise<Result<void, EngineError>>;
  load(id: string): Promise<Result<ResearchRecord, EngineError>>;
  /** The folder a research's downloads go to. */
  folderFor(id: string): string;
}

export interface MediaShape {
  readonly width: number;
  readonly height: number;
  readonly durationMs: number;
}

/** Small RGB frames for QC (ffmpeg in real mode). Codes: CLIP_NOT_FOUND, TOOL_MISSING, INPUT_CORRUPT. */
export interface FramePixels {
  probe(path: string, signal?: AbortSignal): Promise<Result<MediaShape, EngineError>>;
  read(req: {
    readonly path: string;
    readonly atMs: readonly number[];
    /** Width of the frames returned; height keeps the shape. */
    readonly width: number;
    readonly signal?: AbortSignal | undefined;
  }): Promise<Result<PixelFrame[], EngineError>>;
}

/**
 * Downloads proxies and sections with a program the user installed themselves (yt-dlp);
 * nothing is bundled. Codes: BROLL_DOWNLOADER_MISSING, BROLL_DOWNLOAD_FAILED, ABORTED.
 */
export interface SectionDownloader {
  /** The program's path and version, or why it cannot run. */
  available(): Promise<Result<{ readonly program: string; readonly version: string }, EngineError>>;
  /** The exact command a download would run, for the dry run. */
  command(item: DownloadItem, folder: string): readonly string[];
  /** The file written. */
  download(
    item: DownloadItem,
    options: { readonly folder: string; readonly signal?: AbortSignal | undefined },
  ): Promise<Result<string, EngineError>>;
}

/** The B-roll research tools' own adapters. */
export interface BrollResearchKit {
  readonly store: ResearchStore;
  readonly pixels: FramePixels;
  readonly downloader: SectionDownloader;
}
