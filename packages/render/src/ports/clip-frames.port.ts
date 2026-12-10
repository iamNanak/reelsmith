import type { FrameRate } from '@reelsmith/schema';
import type { RgbaImage } from './display-list-painter.port.js';

/** One frame of a video B-roll clip, scaled and cropped to fill `width`×`height`. */
export interface ClipFrameRequest {
  /** Absolute path of the clip (a `video` visual's `data.video`). */
  readonly ref: string;
  /** Time in the clip, ms from its start; past its end the last frame holds. */
  readonly frameMs: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Video B-roll frames, decoded by encode (FFmpeg, video only, audio ignored). Decoding is
 * async but painting is not: `load` gets every frame one output frame needs, then `frame`
 * answers synchronously. A clip that is not asked for in a `load` has its decoder stopped, so
 * memory stays at a few frames per clip on screen. A clip that cannot be decoded answers
 * undefined and render reports it as a missing image.
 */
export interface ClipFrames {
  load(requests: readonly ClipFrameRequest[], rate: FrameRate): Promise<void>;
  frame(request: ClipFrameRequest): RgbaImage | undefined;
  /** Stops every decoder; the caller that opened it closes it once the render ends. */
  close(): Promise<void>;
}
