import type { Rect, Size } from '../domain/geometry.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import type { FrameBand, RgbaRegion, Surface } from '../ports/surface.port.js';
import { createFullPath, createLayerCache, type FullPath } from './napi-full-path.js';

/**
 * The compositor, on @napi-rs/canvas (native Skia). It blends fast where CanvasKit is slow
 * (0006 point 2). putImageData stores premultiplied pixels, so the background forces alpha to
 * 255 first or the colour under a transparent mask pixel would be lost (0006 point 3).
 */

function checkFrame(frame: RgbaFrame, size: Size): void {
  const expected = size.width * size.height * 4;
  if (
    frame.width !== size.width ||
    frame.height !== size.height ||
    frame.data.length !== expected
  ) {
    throw new Error(
      `frame is ${String(frame.width)}×${String(frame.height)} (${String(frame.data.length)} bytes), expected ${String(size.width)}×${String(size.height)}`,
    );
  }
}

function checkBand(band: FrameBand, size: Size): void {
  const { srcY, destY, height } = band;
  const fits = (y: number) => Number.isInteger(y) && y >= 0 && y + height <= size.height;
  if (!fits(srcY) || !fits(destY) || !Number.isInteger(height) || height <= 0) {
    throw new Error(`frame band ${JSON.stringify(band)} does not fit the surface`);
  }
}

function checkRegion(region: RgbaRegion, size: Size): void {
  const { x, y, width, height } = region.box;
  const inside = x >= 0 && y >= 0 && x + width <= size.width && y + height <= size.height;
  // Producers clip to whole pixels; a fractional box would be resampled, so it is a bug.
  const whole = Number.isInteger(x) && Number.isInteger(y);
  if (!inside || !whole || width <= 0 || height <= 0 || region.data.length !== width * height * 4) {
    throw new Error(`layer region ${JSON.stringify(region.box)} does not fit the surface`);
  }
}

/** How a read was composited, or a restore: the canvas caught up before a camera draw. */
export type CompositeKind = 'full' | 'restore';

export interface NapiSurfaceOptions {
  /** Called once per read with its path, and once per restore (tests and benchmarks). */
  readonly onComposite?: (kind: CompositeKind) => void;
}

type Step =
  | { readonly kind: 'clear' }
  | { readonly kind: 'frame'; readonly frame: RgbaFrame; readonly view: Rect | undefined }
  | { readonly kind: 'masked'; readonly frame: RgbaFrame; readonly view: Rect | undefined }
  | { readonly kind: 'band'; readonly frame: RgbaFrame; readonly band: FrameBand }
  | { readonly kind: 'layer'; readonly region: RgbaRegion };

function replay(full: FullPath, step: Step): void {
  if (step.kind === 'clear') full.clear();
  else if (step.kind === 'frame') full.drawFrame(step.frame, step.view);
  else if (step.kind === 'masked') full.drawMasked(step.frame, step.view);
  else if (step.kind === 'band') full.drawFrameBand(step.frame, step.band);
  else full.drawLayer(step.region);
}

/**
 * The steps drawn since the last base (a clear or new footage), and how many of them the
 * whole-frame canvas already shows. Invariant: the canvas shows exactly `log[0, flushed)` on
 * top of what came before the base, and a base either overwrites every pixel or is drawn only
 * once the canvas shows everything recorded before it.
 */
function createStepLog(full: FullPath, report: (kind: CompositeKind) => void) {
  let log: Step[] = [];
  let flushed = 0;
  const sync = (): number => {
    const missing = log.slice(flushed);
    for (const step of missing) replay(full, step);
    flushed = log.length;
    return missing.length;
  };
  return {
    sync,
    add(step: Step) {
      log.push(step);
    },
    /** A clear or unscaled footage overwrites every pixel, so nothing before it matters. */
    overwrite(step: Step) {
      log = [step];
      flushed = 0;
    },
    /** A camera draw blends with what the canvas held (1-unit rounding): catch up first. */
    camera(step: Step) {
      if (sync() > 0) report('restore');
      log = [step];
      flushed = 0;
    },
  };
}

/**
 * Drawing is recorded and checked at once (same throws as before), and composited at read().
 * Callers must not change a frame's or region's bytes between drawing it and the next read.
 */
export function createNapiSurface(size: Size, options: NapiSurfaceOptions = {}): Surface {
  const full = createFullPath(size, createLayerCache());
  const report = options.onComposite ?? (() => undefined);
  const steps = createStepLog(full, report);
  return {
    width: size.width,
    height: size.height,
    clear() {
      steps.overwrite({ kind: 'clear' });
    },
    drawFrame(frame, view) {
      checkFrame(frame, size);
      if (view === undefined) steps.overwrite({ kind: 'frame', frame, view });
      else steps.camera({ kind: 'frame', frame, view });
    },
    drawMasked(frame, view) {
      checkFrame(frame, size);
      steps.add({ kind: 'masked', frame, view });
    },
    drawFrameBand(frame, band) {
      checkFrame(frame, size);
      checkBand(band, size);
      steps.add({ kind: 'band', frame, band });
    },
    drawLayer(layer) {
      checkRegion(layer, size);
      steps.add({ kind: 'layer', region: layer });
    },
    read() {
      steps.sync();
      report('full');
      return full.read();
    },
  };
}
