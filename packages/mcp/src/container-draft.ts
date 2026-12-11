/**
 * Composition root, draft half: the real draft renderer's engines. Imports only the leaf
 * container-clips.ts (never container-real.ts or container.ts), so there is no import cycle.
 */
import type { DraftSink, FrameSource } from '@reelsmith/encode';
import type { DraftEngines } from './adapters/real/real-draft-renderer.adapter.js';
import { renderWithClips, sharedEngines, type ReelParts } from './container-clips.js';

/**
 * The reel's engines with encode's draft encoder and audio master instead of the reel encoder.
 * B-roll clip readers always read forward (maxSkipFrames Infinity), so a draft window's clip
 * frames are the ones the full render decodes, wherever the window starts.
 */
export function draftEngines(parts: ReelParts): DraftEngines<FrameSource, DraftSink> {
  const { encode, renderer, workDir } = parts;
  const clipOptions = { maxSkipFrames: Number.POSITIVE_INFINITY };
  return {
    ...sharedEngines(parts),
    render: renderWithClips(encode, renderer, { workDir, clipOptions }),
    openDraftEncoder: (req) => encode.openDraftEncoder(req),
    renderReelAudio: (req) => encode.renderReelAudio(req),
  };
}
