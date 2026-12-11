import type { Analysis, EngineError, Result } from '@reelsmith/schema';
import type { CutNotes } from '../domain/cut-notes.js';

type PersonMaskStatus = 'none' | 'ready' | 'unavailable';

export interface MaskRequest {
  readonly input: string;
  /** The mask is written to `<outDir>/person-mask.mkv`. */
  readonly outDir: string;
  /** Probed facts: display size, rotation, frame grid and duration. */
  readonly media: Analysis['media'];
  readonly signal?: AbortSignal;
}

/**
 * Writes the person mask video for a clip (Apple Vision helper). An error never fails the
 * analysis: analyze reports it as a warning and records 'unavailable' (except ABORTED).
 */
export interface Masker {
  mask(req: MaskRequest): Promise<Result<PersonMaskStatus, EngineError>>;
}

/** A line of text seen in a frame, in 0–1 frame units with the origin at the top left. */
export interface FrameText {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly text: string;
  readonly confidence: number;
}

export interface TextFindRequest {
  readonly input: string;
  /** Moments to look at, decoded at the clip's full size. */
  readonly atMs: readonly number[];
  /** The clip's size as shown (rotation applied). */
  readonly size: { readonly width: number; readonly height: number };
  readonly signal?: AbortSignal;
}

/**
 * Finds burned-in text (subtitles, banners, captions) in a few frames of a clip. Resolves
 * undefined when it cannot look (not macOS, helper missing or failed): the caller decides.
 */
export interface TextFinder {
  find(req: TextFindRequest): Promise<(readonly FrameText[])[] | undefined>;
}

/** Keeps analyses so later tools can load them by id. */
export interface AnalysisStore {
  /** Returns the path the analysis was written to. */
  save(req: { analysis: Analysis; dir: string }): Promise<Result<string, EngineError>>;
  load(req: { id: string; dir: string }): Promise<Result<Analysis, EngineError>>;
  /** Saves why the cuts are what they are as `<dir>/cut-notes.json`. */
  saveNotes(req: { notes: CutNotes; dir: string }): Promise<Result<void, EngineError>>;
}

export interface Clock {
  now(): Date;
}
