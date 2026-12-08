import type { RgbaFrame } from '../ports/frame.port.js';
import { createNapiSurface } from './napi-surface.adapter.js';

/**
 * Two render speed-ups rest on one property of the native Skia build: drawing a frame's own
 * pixels, blended by their alpha, over the opaque copy of that frame changes no byte. Band
 * compositing leaves the speaker out of the rows outside the band, and the speaker pass skips
 * the redraw when nothing is under it. Arm64 builds have the property; the x64 builds of
 * @napi-rs/canvas round some blends one step off, so there both speed-ups stay off and the
 * output is the plain whole-frame composite (0006 point 7).
 *
 * The probe draws every channel value at every alpha (256 × 256 pixels, about 15 ms, once per
 * process), which covers every case the blend can meet: a proof for this build, not a sample.
 */

/** Which speed paths the composition root turns on for this build. */
export interface NapiCompositing {
  /** Composite band-only frames through a canvas as tall as the band (NapiSurfaceOptions). */
  readonly bands: boolean;
  /** Skip the speaker cut-out over its own footage when nothing is drawn under it. */
  readonly skipSpeakerOverOwnFootage: boolean;
}

const SIDE = 256;

/** Pixel (value, alpha): R = value, G = 255 − value, B = 7 × value mod 256, A = alpha. */
function everyValueAtEveryAlpha(): RgbaFrame {
  const data = new Uint8Array(SIDE * SIDE * 4);
  for (let i = 0; i < data.length; i += 4) {
    const [value, alpha] = [(i / 4) % SIDE, Math.floor(i / 4 / SIDE)];
    data.set([value, 255 - value, (value * 7) % 256, alpha], i);
  }
  return { width: SIDE, height: SIDE, data };
}

/** Blends the probe frame over itself on the whole-frame path and compares the bytes. */
export function napiSelfBlendIsExact(): boolean {
  const frame = everyValueAtEveryAlpha();
  const surface = createNapiSurface({ width: SIDE, height: SIDE }, { bands: false });
  surface.drawFrame(frame);
  const before = surface.read();
  surface.drawMasked(frame);
  return Buffer.compare(surface.read(), before) === 0;
}

let probed: NapiCompositing | undefined;

/** The speed paths for this build, probed on first use and kept for the process. */
export function napiCompositing(): NapiCompositing {
  if (probed === undefined) {
    const exact = napiSelfBlendIsExact();
    probed = { bands: exact, skipSpeakerOverOwnFootage: exact };
  }
  return probed;
}
