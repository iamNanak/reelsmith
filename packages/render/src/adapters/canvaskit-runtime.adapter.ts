import { createRequire } from 'node:module';
import type { CanvasKit, MallocObj, Surface as CkSurface } from 'canvaskit-wasm';
import type { Rect, Size } from '../domain/geometry.js';

/**
 * Shared CanvasKit plumbing. Only the `bin/full` build has Skottie (0006). The module is
 * loaded once per process; each painter gets its own raster surface and read-back buffer.
 */
type CanvasKitInit = () => Promise<CanvasKit>;

const require = createRequire(import.meta.url);
let loading: Promise<CanvasKit> | undefined;

export function loadCanvasKit(): Promise<CanvasKit> {
  loading ??= (require('canvaskit-wasm/bin/full/canvaskit.js') as CanvasKitInit)();
  return loading;
}

export interface CkStage {
  readonly ck: CanvasKit;
  readonly size: Size;
  readonly surface: CkSurface;
  /** Read-back buffer in the WASM heap, one full frame. */
  readonly pixels: MallocObj;
}

export function createStage(ck: CanvasKit, size: Size): CkStage {
  const surface = ck.MakeSurface(size.width, size.height);
  if (surface === null) throw new Error('CanvasKit could not make a raster surface');
  return { ck, size, surface, pixels: ck.Malloc(Uint8Array, size.width * size.height * 4) };
}

export function deleteStage(stage: CkStage): void {
  stage.surface.delete();
  stage.ck.Free(stage.pixels);
}

/** Copies `box` out of `canvas` as unpremultiplied RGBA (a fresh array the caller owns). */
export function readRegion(
  stage: CkStage,
  canvas: ReturnType<CkSurface['getCanvas']>,
  box: Rect,
): Uint8Array {
  const { ck } = stage;
  const info = {
    width: box.width,
    height: box.height,
    colorType: ck.ColorType.RGBA_8888,
    alphaType: ck.AlphaType.Unpremul,
    colorSpace: ck.ColorSpace.SRGB,
  };
  canvas.readPixels(box.x, box.y, info, stage.pixels, box.width * 4);
  const heap = stage.pixels.toTypedArray() as Uint8Array;
  return heap.slice(0, box.width * box.height * 4);
}

/** Starts drawing a layer: everything outside `box` is left alone, inside is cleared. */
export function beginLayer(stage: CkStage, box: Rect) {
  const { ck } = stage;
  const canvas = stage.surface.getCanvas();
  canvas.save();
  canvas.clipRect(ck.XYWHRect(box.x, box.y, box.width, box.height), ck.ClipOp.Intersect, false);
  canvas.clear(ck.TRANSPARENT);
  return canvas;
}

export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer;
}
