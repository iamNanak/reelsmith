import { imageBox, planComposite, type DrawStep } from '../domain/composite-plan.js';
import type { FrameView, Rect, Size } from '../domain/geometry.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import type { FrameBand, ImageDraw, RgbaRegion, Surface } from '../ports/surface.port.js';
import { createBandPath } from './napi-band-path.js';
import {
  createFullPath,
  createLayerCache,
  replay,
  type FullPath,
  type Step,
} from './napi-full-path.js';
import { createImageCache } from './napi-image-draw.js';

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

const finite = (rect: Rect) =>
  [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) &&
  rect.width > 0 &&
  rect.height > 0;

const whole = (rect: Rect) => [rect.x, rect.y, rect.width, rect.height].every(Number.isInteger);

function checkView(view: FrameView | undefined): void {
  if (view?.clip !== undefined && !(finite(view.clip) && whole(view.clip))) {
    throw new Error(`camera clip ${JSON.stringify(view.clip)} is not whole pixels`);
  }
}

/** The image's bytes match its size, and `src` (when given) lies inside it. */
function imageFits(draw: ImageDraw): boolean {
  const { image, src } = draw;
  if (image.width <= 0 || image.height <= 0) return false;
  if (image.data.length !== image.width * image.height * 4) return false;
  if (src === undefined) return true;
  const inside = src.x + src.width <= image.width && src.y + src.height <= image.height;
  return finite(src) && src.x >= 0 && src.y >= 0 && inside;
}

function checkImage(draw: ImageDraw): void {
  const { src, dest, clip, opacity } = draw;
  const wholeClip = clip === undefined || whole(clip);
  const shown = opacity >= 0 && opacity <= 1;
  if (!imageFits(draw) || !finite(dest) || !wholeClip || !shown) {
    throw new Error(`image draw ${JSON.stringify({ src, dest, clip, opacity })} is invalid`);
  }
}

/** How a read was composited, or a restore: the canvas caught up before a camera draw. */
export type CompositeKind = 'footage' | 'band' | 'full' | 'restore';

export interface NapiSurfaceOptions {
  /**
   * Composite frames that only change a band of rows through a canvas as tall as the band
   * (default true). False keeps every frame on the whole-frame path: the kill switch.
   */
  readonly bands?: boolean;
  /** Called once per read with its path, and once per restore (tests and benchmarks). */
  readonly onComposite?: (kind: CompositeKind) => void;
  /** Called each time an image is uploaded to a canvas (tests: one upload per image). */
  readonly onUpload?: () => void;
}

function drawStep(step: Step): DrawStep {
  // A blurred backdrop covers every pixel: like a clear, it keeps the whole-frame path.
  if (step.kind === 'blurred') return { kind: 'clear' };
  if (step.kind === 'layer') return { kind: 'layer', box: step.region.box };
  if (step.kind === 'image') return { kind: 'image', box: step.box };
  if (step.kind === 'frame' || step.kind === 'masked') {
    return { kind: step.kind, source: step.frame, scaled: step.view !== undefined };
  }
  return { kind: step.kind };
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
    current: (): readonly Step[] => log,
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

/** The step log plus the read that picks footage, band or whole-frame compositing. */
function createCompositor(size: Size, options: NapiSurfaceOptions) {
  const layerCanvas = createLayerCache();
  const imageCanvas = createImageCache(options.onUpload);
  const full = createFullPath(size, layerCanvas, imageCanvas);
  const bandPath = createBandPath(size.width, layerCanvas, imageCanvas);
  const report = options.onComposite ?? (() => undefined);
  const steps = createStepLog(full, report);
  const read = (): Uint8Array => {
    const log = steps.current();
    const plan =
      options.bands === false ? undefined : planComposite(log.map(drawStep), size.height);
    if (plan?.kind === 'footage' && log[0]?.kind === 'frame') {
      report('footage');
      return bandPath.footage(log[0].frame);
    }
    if (plan?.kind === 'band') {
      report('band');
      return bandPath.band({ steps: log, top: plan.top, bottom: plan.bottom });
    }
    // Footage and band reads leave the whole canvas behind; it catches up here on the steps
    // it has not drawn (a camera base caught up before it was recorded).
    steps.sync();
    report('full');
    return full.read();
  };
  return { steps, read, release: imageCanvas.release };
}

/** A stage backdrop overwrites every pixel, so nothing recorded before it matters. */
function blurredFrame(
  steps: ReturnType<typeof createStepLog>,
  size: Size,
): NonNullable<Surface['drawBlurredFrame']> {
  return (frame, look) => {
    checkFrame(frame, size);
    steps.overwrite({ kind: 'blurred', frame, look });
  };
}

/**
 * Drawing is recorded and checked at once (same throws as before), and composited at read().
 * Callers must not change a frame's or region's bytes between drawing it and the next read.
 */
export function createNapiSurface(size: Size, options: NapiSurfaceOptions = {}): Surface {
  const { steps, read, release } = createCompositor(size, options);
  return {
    width: size.width,
    height: size.height,
    clear() {
      steps.overwrite({ kind: 'clear' });
    },
    drawFrame(frame, view) {
      checkFrame(frame, size);
      checkView(view);
      // A clipped view puts the frame's own bytes around its clip, so it covers every pixel.
      if (view === undefined || view.clip !== undefined)
        steps.overwrite({ kind: 'frame', frame, view });
      else steps.camera({ kind: 'frame', frame, view });
    },
    drawMasked(frame, view) {
      checkFrame(frame, size);
      checkView(view);
      steps.add({ kind: 'masked', frame, view });
    },
    drawFrameBand(frame, band) {
      checkFrame(frame, size);
      checkBand(band, size);
      steps.add({ kind: 'band', frame, band });
    },
    drawBlurredFrame: blurredFrame(steps, size),
    drawLayer(layer) {
      checkRegion(layer, size);
      steps.add({ kind: 'layer', region: layer });
    },
    drawImage(draw) {
      checkImage(draw);
      // Nothing of it lands on the surface: record nothing, so the frame composites as before.
      const box = imageBox(draw.dest, draw.clip, size);
      if (box !== undefined) steps.add({ kind: 'image', draw, box });
    },
    release,
    read,
  };
}
