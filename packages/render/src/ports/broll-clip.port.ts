import type { EngineError, FrameRate, Result } from '@reelsmith/schema';
import type { Size } from '../domain/geometry.js';
import type { RgbaImage } from './surface.port.js';

/**
 * B-roll clips (video, animated GIF/WebP) as RGBA frames on the reel's frame grid. The same
 * shape as encode's `BrollClipRequest`/`BrollClipFrames`; mcp adapts `openBrollClip` to it
 * (render never imports encode).
 */

/** One B-roll clip window, read on the reel's frame grid. */
export interface BrollClipRequest {
  readonly path: string;
  /** Where in the clip the window starts; ignored when `loop`. */
  readonly trimStartMs: number;
  /** The reel's frame rate: image k is clip time trimStart + k × den/num. */
  readonly rate: FrameRate;
  /** Images wanted: the output frames of the window plus any hold after it. */
  readonly frames: number;
  readonly box: Size;
  readonly mode: 'cover' | 'contain';
  /** 0..1 within the overflow, cover only; default the centre. */
  readonly focus?: { readonly x: number; readonly y: number };
  /** Animated GIF/WebP: play over and over instead of holding the last frame. */
  readonly loop: boolean;
  readonly signal?: AbortSignal;
}

export interface BrollClipFrames {
  /**
   * Exactly `frames` images: the box for cover, fitted inside the box (aspect kept, no padding)
   * for contain. Iterable once. A failure part-way throws; an error carrying an EngineError as
   * `error` keeps its code, any other is BROLL_UNSUPPORTED.
   */
  frames(): AsyncIterable<RgbaImage>;
  /** Stops reading and waits for the reader to exit. */
  close(): Promise<void>;
}

export interface BrollClipSource {
  open(req: BrollClipRequest): Promise<Result<BrollClipFrames, EngineError>>;
}
