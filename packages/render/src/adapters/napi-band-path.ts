import { createCanvas, ImageData, type Canvas, type SKRSContext2D } from '@napi-rs/canvas';
import type { RgbaFrame } from '../ports/frame.port.js';
import type { ImageDraw } from '../ports/surface.port.js';
import { clamped, type LayerCanvas, type Step } from './napi-full-path.js';
import { createImageCache, drawImageOn, type ImageCanvas } from './napi-image-draw.js';

/**
 * Band compositing: the output starts as an opaque copy of the footage made in JS, and only
 * the rows the layers touch go through Skia, on a canvas as tall as those rows. On napi the
 * first read after a draw costs a pass over the whole canvas, so a short canvas is what saves
 * the time; a dirty-rect put on the full canvas does not (render speed step 3 plan, F3).
 *
 * Why the bytes equal the whole-frame path: opaque footage is put and read back exactly; the
 * layers are already rasterised at whole-pixel boxes and drawn 1:1, so moving them up by `top`
 * rows changes no blend; the speaker is the same rows of the same frame, put and drawn 1:1.
 * An image is drawn with the same calls under a whole-row translation, which moves Skia's
 * sample points by whole pixels and so samples and covers the same (pinned by a test).
 * Outside the band the speaker is left out, which equals drawing it only where blending a
 * frame over itself changes no byte: arm64 Skia, not x64. The composition root turns bands on
 * only where napi-blend-probe finds that (0006 point 7).
 */

/** Footage rows top..bottom plus the frame's layers and speaker inside them. */
interface BandInput {
  /** The frame's steps: unscaled footage first, then layers and its own unscaled speaker. */
  readonly steps: readonly Step[];
  readonly top: number;
  readonly bottom: number;
}

export interface BandPath {
  /** The footage with alpha 255, in a new buffer: a frame with nothing drawn over it. */
  footage(frame: RgbaFrame): Uint8Array;
  band(input: BandInput): Uint8Array;
}

/**
 * Canvas pairs kept, one per band height, most recent first. Caption pages switch between a
 * few heights; a pair made anew at each switch leaves its native pixels for the GC to free
 * (36 pairs in the 1,800-frame render-soak; 5 when kept). Worst case four pairs of 70 % of
 * a frame (46 MB at 1080×1920); caption bands are a few hundred rows, about 2 MB a pair.
 */
const BAND_CANVASES = 4;

interface BandCanvases {
  readonly height: number;
  readonly ctx: SKRSContext2D;
  /** The speaker's rows, uploaded with their mask alpha and blended over the band. */
  readonly speaker: Canvas;
}

function opaqueOut(frame: RgbaFrame): Uint8Array {
  const out = frame.data.slice();
  for (let i = 3; i < out.length; i += 4) out[i] = 255;
  return out;
}

function rows(data: Uint8Array, input: BandInput, width: number): ImageData {
  const rowBytes = width * 4;
  const slice = data.subarray(input.top * rowBytes, input.bottom * rowBytes);
  return new ImageData(clamped(slice), width, input.bottom - input.top);
}

interface BandImage {
  readonly image: Canvas;
  readonly draw: ImageDraw;
  readonly top: number;
}

/** The image's own calls, moved up by the band's top row. */
function drawImageStep(ctx: SKRSContext2D, input: BandImage): void {
  ctx.save();
  ctx.translate(0, -input.top);
  drawImageOn(ctx, input.image, input.draw);
  ctx.restore();
}

export function createBandPath(
  width: number,
  layerCanvas: LayerCanvas,
  imageCanvas: ImageCanvas = createImageCache(),
): BandPath {
  let kept: BandCanvases[] = [];
  const canvasesFor = (height: number): BandCanvases => {
    const hit = kept.find((entry) => entry.height === height);
    const canvases = hit ?? {
      height,
      ctx: createCanvas(width, height).getContext('2d'),
      speaker: createCanvas(width, height),
    };
    kept = [canvases, ...kept.filter((entry) => entry !== canvases)].slice(0, BAND_CANVASES);
    return canvases;
  };
  return {
    footage: opaqueOut,
    band(input) {
      const [first] = input.steps;
      if (first?.kind !== 'frame') throw new Error('a band starts with its footage');
      const out = opaqueOut(first.frame);
      const { ctx, speaker } = canvasesFor(input.bottom - input.top);
      ctx.putImageData(rows(out, input, width), 0, 0);
      for (const step of input.steps.slice(1)) {
        if (step.kind === 'layer') {
          ctx.drawImage(layerCanvas(step.region), step.region.box.x, step.region.box.y - input.top);
        } else if (step.kind === 'masked') {
          speaker.getContext('2d').putImageData(rows(step.frame.data, input, width), 0, 0);
          ctx.drawImage(speaker, 0, 0);
        } else if (step.kind === 'image') {
          const image = imageCanvas(step.draw.image, step.draw.reuseKey);
          drawImageStep(ctx, { image, draw: step.draw, top: input.top });
        }
      }
      out.set(ctx.getImageData(0, 0, width, input.bottom - input.top).data, input.top * width * 4);
      return out;
    },
  };
}
