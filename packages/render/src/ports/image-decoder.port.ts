import type { EngineError, Result } from '@reelsmith/schema';
import type { Size } from '../domain/geometry.js';
import type { RgbaImage } from './surface.port.js';

/** A decoded B-roll picture; `hasAlpha` is true when any pixel is not fully opaque. */
export interface DecodedPicture {
  readonly image: RgbaImage;
  readonly hasAlpha: boolean;
}

/** Turns a picture file into pixels for the compositor. */
export interface ImageDecoder {
  /**
   * EXIF orientation applied, sRGB 8-bit, unpremultiplied; scaled down (never up) to fit
   * maxSize, keeping the aspect. BROLL_FILE_NOT_FOUND when the file is gone,
   * BROLL_UNSUPPORTED when it cannot be decoded.
   */
  decode(req: {
    readonly path: string;
    readonly maxSize: Size;
  }): Promise<Result<DecodedPicture, EngineError>>;
  /** A `size`-sized cover-fit copy, blurred by blurPx and darkened by `darken` (0..1), opaque. */
  blurredBackdrop(req: {
    readonly image: RgbaImage;
    readonly size: Size;
    readonly blurPx: number;
    readonly darken: number;
  }): Promise<Result<RgbaImage, EngineError>>;
}
