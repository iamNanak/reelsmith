import type { EngineError, Result } from '@reelsmith/schema';

/** One picture (or clip) that could go on a line: the user's own file or a CC0 / public-domain one. */
export interface BrollCandidate {
  /** `folder:<path inside the user's B-roll folder>` or `openverse:<uuid>`. */
  readonly id: string;
  readonly source: 'folder' | 'openverse';
  readonly title: string;
  readonly creator?: string;
  /** "your own", "CC0 1.0" or "Public Domain Mark 1.0"; nothing else is ever offered. */
  readonly licence: string;
  readonly licenceUrl?: string;
  /** The page the picture comes from, for the record. */
  readonly sourcePage?: string;
  readonly width?: number;
  readonly height?: number;
  /** The source's own tags, lower case or as given (Openverse). */
  readonly tags?: readonly string[];
  /** On disk already: the user's own files, and pictures fetched before. */
  readonly path?: string;
  /** A video clip (MP4, MOV) from the user's own folder, not a picture. */
  readonly video?: boolean;
}

/** A picture on this computer, ready for a `photo` visual's `image`. */
export interface BrollFile {
  readonly candidate: BrollCandidate;
  /** Absolute path of the picture. */
  readonly path: string;
  /** Provenance next to a downloaded picture (`<id>.json`); none for the user's own files. */
  readonly recordPath?: string;
  /** Bytes downloaded by this call (0 when it was on disk). */
  readonly downloadedBytes: number;
}

interface BrollSearchOptions {
  /** Candidates wanted, best first. */
  readonly limit: number;
  readonly signal?: AbortSignal | undefined;
}

/** A small preview of a candidate for the agent to look at. */
export interface BrollThumbnail {
  readonly data: Uint8Array;
  readonly mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
}

/** One usable shot of a long video in the user's folder, between two scene cuts. */
export interface FootageShot {
  /** `shot:<path inside the folder>#<startMs>`. */
  readonly id: string;
  /** Absolute path of the video. */
  readonly path: string;
  readonly startMs: number;
  readonly endMs: number;
  /** Mean luma 0–255 and median frame change 0–1. */
  readonly luma: number;
  readonly motion: number;
  /** Mostly a title card: used only on a line that names the file. */
  readonly title: boolean;
  /** Words of the file and folder names, notes and the shot's look ("dark", "busy"). */
  readonly tags: readonly string[];
  /** A JPEG of the shot's middle (its kept band), in the footage cache. */
  readonly thumbnail?: string;
  /** The video's size as shown. */
  readonly width: number;
  readonly height: number;
  /** Bands cut off the top and bottom: letterbox bars, burned-in text, logos. */
  readonly crop: { readonly top: number; readonly bottom: number };
  /** Wide footage is shown as a 4:3 window on white. */
  readonly onWhite: boolean;
  /** How much the kept band is blown up on a 9:16 frame. */
  readonly scale: number;
  /** Blown up past the limit (REELSMITH_FOOTAGE_MAX_UPSCALE, 1.3): never handed out. */
  readonly soft: boolean;
  /** The footage's original link, from its notes file, for the credits. */
  readonly sourceUrl?: string;
}

/** The shots of one video and how many stretches were left out, by reason. */
export interface FootageFile {
  /** Path inside the B-roll folder. */
  readonly file: string;
  readonly path: string;
  readonly durationMs: number;
  /** Size as shown. */
  readonly width: number;
  readonly height: number;
  readonly shots: readonly FootageShot[];
  readonly dropped: {
    readonly short: number;
    readonly black: number;
    readonly static: number;
    /** Too much of the picture was bars, burned-in text or logo. */
    readonly overlay: number;
  };
}

export interface FootageReport {
  readonly files: readonly FootageFile[];
  /** The upscale limit shots were checked against. */
  readonly maxUpscale: number;
  /** Videos still being indexed: asking again later finds them. */
  readonly pending: readonly string[];
  readonly problems: readonly { readonly file: string; readonly message: string }[];
}

/**
 * Pictures for B-roll: the user's own folder first, then CC0 / public-domain pictures from the
 * web (Openverse). Error codes: BROLL_SEARCH_FAILED (offline, rate limit, HTTP error),
 * BROLL_UNKNOWN (no such id), BROLL_NOT_FREE (licence is not CC0 or public domain),
 * BROLL_TOO_BIG, BROLL_NOT_A_PICTURE, ABORTED.
 */
export interface BrollLibrary {
  search(
    query: string,
    options: BrollSearchOptions,
  ): Promise<Result<BrollCandidate[], EngineError>>;
  /** The picture on disk: downloaded (with its provenance record) unless it already is. */
  fetch(
    id: string,
    options: { readonly signal?: AbortSignal | undefined },
  ): Promise<Result<BrollFile, EngineError>>;
  /** A small preview, or undefined when the source has none. */
  thumbnail(
    id: string,
    options: { readonly signal?: AbortSignal | undefined },
  ): Promise<BrollThumbnail | undefined>;
  /**
   * The folder's videos cut into shots (cached by file hash and mtime); waits up to `waitMs`
   * and reports the rest as pending. Absent when there is no folder (fake mode).
   */
  footage?(options: {
    readonly waitMs: number;
    readonly signal?: AbortSignal | undefined;
  }): Promise<FootageReport>;
  /**
   * Text lines burned into a footage file at a few moments (decoded at full size), per moment;
   * undefined when it cannot look (not macOS, or the Vision helper is missing).
   */
  findText?(req: {
    readonly path: string;
    readonly atMs: readonly number[];
    readonly size: { readonly width: number; readonly height: number };
    readonly signal?: AbortSignal | undefined;
  }): Promise<(readonly SeenTextLine[])[] | undefined>;
}

/** A line of text seen in a frame, in 0–1 frame units from the top left. */
export interface SeenTextLine {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly text: string;
  readonly confidence: number;
}
