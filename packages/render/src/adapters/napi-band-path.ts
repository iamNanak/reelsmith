import { createCanvas, ImageData, type Canvas, type SKRSContext2D } from '@napi-rs/canvas';
import type { RgbaFrame } from '../ports/frame.port.js';
import { clamped, type LayerCanvas, type Step } from './napi-full-path.js';

/**
 * Band compositing: the output starts as an opaque copy of the footage made in JS, and only
 * the rows the layers touch go through Skia, on a canvas as tall as those rows. On napi the
 * first read after a draw costs a pass over the whole canvas, so a short canvas is what saves
 * the time; a dirty-rect put on the full canvas does not (render speed step 3 plan, F3).
 *
 * Why the bytes equal the whole-frame path: opaque footage is put and read back exactly; the
 * layers are already rasterised at whole-pixel boxes and drawn 1:1, so moving them up by `top`
 * rows changes no blend; the speaker is the same rows of the same frame, put and drawn 1:1.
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

export function createBandPath(width: number, layerCanvas: LayerCanvas): BandPath {
  let canvases: BandCanvases | undefined;
  // Reused while the band keeps its height (a caption page), else made anew.
  const canvasesFor = (height: number): BandCanvases => {
    if (canvases?.height !== height) {
      const ctx = createCanvas(width, height).getContext('2d');
      canvases = { height, ctx, speaker: createCanvas(width, height) };
    }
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
        }
      }
      out.set(ctx.getImageData(0, 0, width, input.bottom - input.top).data, input.top * width * 4);
      return out;
    },
  };
}
