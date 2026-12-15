import type { GrayFrame } from '@reelsmith/clone';
import { engineError, err, ok } from '@reelsmith/schema';
import type { GrayFrameRequest, GrayFrameSampler } from '../../ports/gray-frames.port.js';

/** The frame the fake returns for one sampled time; undefined leaves that time out (unreadable). */
export type GrayFrameScript = (req: {
  path: string;
  atMs: number;
  index: number;
}) => GrayFrame | undefined;

export interface FakeGrayFrames extends GrayFrameSampler {
  /** Every request, for tests that check the sampler was (not) called. */
  readonly calls: GrayFrameRequest[];
}

/** A plain mid-grey frame: no text anywhere. */
function plain(req: GrayFrameRequest): GrayFrame {
  return {
    width: req.width,
    height: req.height,
    pixels: new Uint8Array(req.width * req.height).fill(110),
  };
}

/** Scripted frames, or plain grey ones (no burned captions) when no script is given. */
export function createFakeGrayFrames(script?: GrayFrameScript): FakeGrayFrames {
  const calls: GrayFrameRequest[] = [];
  return {
    calls,
    sample: (req) => {
      calls.push(req);
      if (req.signal?.aborted === true) {
        return Promise.resolve(err(engineError('ABORTED', 'Frame sampling was cancelled.')));
      }
      const frames = req.atMs.map((atMs, index) =>
        script === undefined ? plain(req) : script({ path: req.path, atMs, index }),
      );
      return Promise.resolve(ok(frames.filter((frame) => frame !== undefined)));
    },
  };
}
