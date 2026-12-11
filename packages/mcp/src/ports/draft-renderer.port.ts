import type { Analysis, Canvas, EditPlan, EngineError, FrameRate, Result } from '@reelsmith/schema';
import type { DraftScale, DraftStride } from '../domain/draft-window.js';
import type { RenderLook } from '../domain/render-look.js';
import type { VoiceRequest } from '../domain/render-options.js';

export type { DraftScale, DraftStride } from '../domain/draft-window.js';

export interface DraftVideoRequest {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  /** Which of the plan's canvases; the plan's first when absent. */
  readonly canvas?: Canvas;
  readonly look?: RenderLook;
  /** Output time of the window (ms), at most MAX_DRAFT_MS long. */
  readonly startMs: number;
  readonly endMs: number;
  readonly stride: DraftStride;
  readonly scale: DraftScale;
  /** Final path; written as `<outPath>.part` and renamed when done. */
  readonly outPath: string;
  readonly signal?: AbortSignal;
}

/** A finished draft window: the reel's frames `firstFrame + k × stride`, timestamps from 0. */
export interface DraftVideo {
  readonly firstFrame: number;
  readonly frameCount: number;
  readonly fps: FrameRate;
  /** Time of the first frame: where the player places the window file's timestamp 0. */
  readonly startMs: number;
  readonly endMs: number;
  /** MediaSource type of the file, e.g. `video/mp4; codecs="avc1.64002A"`. */
  readonly mime: string;
}

export interface DraftAudioRequest {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly voice?: VoiceRequest;
  readonly outPath: string;
  readonly signal?: AbortSignal;
}

/** The reel's audio master. */
export interface DraftAudio {
  readonly mime: string;
  /** The AAC encoder's delay at the file's start: the player sets `timestampOffset = -primingSec`. */
  readonly primingSec: number;
}

/**
 * Draws a short window of a reel exactly as the full render draws those frames, downscaled into
 * a small fragmented MP4, and the reel's whole audio once as a fragmented m4a.
 */
export interface DraftRenderer {
  /** Errors: DRAFT_OUT_OF_RANGE, ABORTED, CLIP_NOT_FOUND, style slot codes, encode codes. Writes outPath (via .part). */
  video(req: DraftVideoRequest): Promise<Result<DraftVideo, EngineError>>;
  /** Errors: ABORTED, MUSIC_TRACK_NOT_FOUND, ASSET_NOT_INSTALLED, encode codes. */
  audio(req: DraftAudioRequest): Promise<Result<DraftAudio, EngineError>>;
}
