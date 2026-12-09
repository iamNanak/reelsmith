import type { EngineError, Result } from '@reelsmith/schema';
import type { CaptionPaint } from '../domain/caption-paint.js';
import type { Rect } from '../domain/geometry.js';
import type { BundledFont, FontFace } from './font-provider.port.js';
import type { RgbaRegion } from './surface.port.js';
import type { TextMeasurer } from './text-measurer.port.js';

/** A filled Lottie plus the font bytes for each `fonts.list[].fName` it uses. */
export interface CueTemplate {
  readonly lottie: unknown;
  readonly fonts: Readonly<Record<string, Uint8Array>>;
  /** Where the Lottie's whole frame is drawn on the canvas (FrameLayout.designDest). */
  readonly dest: Rect;
}

/** The fonts a painter may use: the bundled ones, plus the style's caption font if it has one. */
export interface PainterFonts {
  readonly bundled: readonly BundledFont[];
  /**
   * Tried first for captions, before the bundled Latin → Devanagari → emoji fallbacks. Its
   * family is looked up among the named faces like any other request.
   */
  readonly caption?: FontFace;
  /**
   * The translation's own font (the second caption line), tried first for translation runs,
   * before the bundled fallbacks. Absent: translation runs use the caption chain.
   */
  readonly translation?: FontFace;
}

/** Measuring and glyph coverage with one caption font chain. */
export interface CaptionText {
  readonly measurer: TextMeasurer;
  /** Characters in `text` that none of the chain's fonts can draw. */
  missingGlyphs(text: string): string[];
}

export interface CueTextRequest {
  readonly text: string;
  readonly sizePx: number;
  /** The Lottie font name (fName) and its bytes. */
  readonly font: { readonly name: string; readonly bytes: Uint8Array };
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
  /** Shapes with the caption font chain (style font first, then bundled), for caption layout. */
  readonly measurer: TextMeasurer;
  /**
   * Shaped width in px of one line of cue text in exactly `font` (the file Skottie gets for
   * that Lottie font name, no fallback), for fitting slot text to its box.
   */
  measureCueText(request: CueTextRequest): number;
  /** Characters in `text` that none of the caption fonts can draw. */
  missingGlyphs(text: string): string[];
  /**
   * The translation font chain (its own font, then the bundled fallbacks), only when the style
   * gives the translation its own font; else translations use `measurer` and `missingGlyphs`.
   */
  readonly translation?: CaptionText;
  /** TEMPLATE_INVALID when the Lottie player cannot read the template. */
  loadCue(template: CueTemplate): Result<CueAnimation, EngineError>;
  paintCaption(paint: CaptionPaint): RgbaRegion | undefined;
  dispose(): void;
}
