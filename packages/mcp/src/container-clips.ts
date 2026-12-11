/**
 * Leaf of the composition root: the parts both the reel renderer and the project exporter are
 * built from, and the clip-aware render. Nothing here imports container-real.ts.
 */
import type { Encode, MusicLibrary as EncodeMusicLibrary } from '@reelsmith/encode';
import type { WorkFs } from '@reelsmith/platform';
import type { Renderer } from '@reelsmith/render';
import { shotChangesIn } from './container-real-analyze.js';
import type { BrollProbe } from './ports/broll-probe.port.js';

/** What the real engine's adapters are wired from. */
export interface ReelParts {
  readonly encode: Encode;
  readonly renderer: Renderer;
  readonly music: EncodeMusicLibrary;
  readonly fs: WorkFs;
  readonly workDir: string;
  readonly brollProbe: BrollProbe;
}

/** Video B-roll decoders live for one render and stop with it; caption pages break at shots. */
export function renderWithClips(
  encode: Encode,
  renderer: Renderer,
  options: { readonly workDir: string },
): Renderer['render'] {
  return async (req) => {
    const shots = await shotChangesIn(req.analysis, options.workDir);
    const clips = encode.openClipFrames(req.signal);
    try {
      return await renderer.render({ ...req, ...shots, clips });
    } finally {
      await clips.close();
    }
  };
}
