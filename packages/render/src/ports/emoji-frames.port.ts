import type { CanvasSize } from '@reelsmith/schema';
import type { Rect } from '../domain/geometry.js';
import type { ImageSource } from './display-list-painter.port.js';
import type { DisplayList } from './visual-frames.port.js';

/**
 * The viz → render handoff for emoji pops, same shapes as @reelsmith/viz's `EmojiPop` and
 * `emojiPopFrame`; the composition root passes viz's function in.
 */
export interface EmojiPopSpec {
  /** The word it pops on. */
  readonly word: number;
  /** Output ms it pops at (the word's start). */
  readonly atMs: number;
  /** Noto code point(s), e.g. `1f525`; drawn from the image ref `emoji:<code>`. */
  readonly emoji: string;
}

export interface EmojiFrameRequest {
  readonly pop: EmojiPopSpec;
  readonly atMs: number;
  readonly size: CanvasSize;
  readonly captionBox?: Rect;
  readonly faceBox?: Rect;
  /** The face without hair room (eyes and mouth); a pop by the head never covers it. */
  readonly faceCore?: Rect;
  readonly exitByMs?: number;
  /** The caption line holding the pop's word (with its pill or plate pad): the emoji sits at its end. */
  readonly beside?: Rect;
}

export type EmojiFrameFn = (request: EmojiFrameRequest) => DisplayList;

/** Emoji images by code, decoded ahead of the frames; codes it could not read are `missing`. */
export interface EmojiImages {
  load(codes: readonly string[]): Promise<{ images: ImageSource; missing: readonly string[] }>;
}
