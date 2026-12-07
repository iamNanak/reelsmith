import type { EngineError, Result } from '@reelsmith/schema';
import type { Rect } from '../domain/geometry.js';
import type { RgbaRegion } from './surface.port.js';
import type { TextMeasurer } from './text-measurer.port.js';

/** One piece of caption text at its top-left corner, in frame pixels. */
export interface TextRun {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  /** '#RRGGBB'. */
  readonly color: string;
}

/** A caption page, already laid out by the domain: the painter only draws it. */
export interface CaptionPaint {
  /** The region to return, in frame pixels; runs outside it are clipped. */
  readonly box: Rect;
  readonly fontPx: number;
  readonly runs: readonly TextRun[];
}

/** A filled Lottie plus the font bytes for each `fonts.list[].fName` it uses. */
export interface CueTemplate {
  readonly lottie: unknown;
  readonly fonts: Readonly<Record<string, Uint8Array>>;
}

export interface CueAnimation {
  /** The cue at a (fractional) Lottie frame; undefined when it draws nothing. */
  paint(frame: number): RgbaRegion | undefined;
  dispose(): void;
}

/**
 * Draws the transparent layers (Lottie cues and caption pages) with bundled fonts only, and
 * hands back just each layer's bounding region so little pixel data crosses to the Surface.
 */
export interface LayerPainter {
  /** Shapes with the caption fonts, for caption layout. */
  readonly measurer: TextMeasurer;
  /** Characters in `text` that none of the bundled fonts can draw. */
  missingGlyphs(text: string): string[];
  /** TEMPLATE_INVALID when the Lottie player cannot read the template. */
  loadCue(template: CueTemplate): Result<CueAnimation, EngineError>;
  paintCaption(paint: CaptionPaint): RgbaRegion | undefined;
  dispose(): void;
}
