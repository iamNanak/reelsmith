import { createNodeProcessRunner, findBinary } from '@reelsmith/platform';
import type { CloneDeps, CloneSettings } from '../application/clone-deps.js';
import {
  createFfmpegAudioDecoder,
  createFfmpegFrameSampler,
  createFfmpegSceneScorer,
  createFfprobeReelProbe,
} from './ffmpeg-reel-media.adapter.js';
import { createUnavailableCaptionText } from './unavailable-caption-text.adapter.js';

export interface NodeCloneOptions {
  readonly settings?: Partial<CloneSettings>;
}

/**
 * Real adapters for createCloner, for the mcp composition root to call. Missing binaries are
 * passed by name so the first run reports TOOL_MISSING with an install hint.
 */
export async function createNodeCloneDeps(options: NodeCloneOptions = {}): Promise<CloneDeps> {
  const runner = createNodeProcessRunner();
  const ffmpeg = (await findBinary('ffmpeg')) ?? 'ffmpeg';
  const ffprobe = (await findBinary('ffprobe')) ?? 'ffprobe';
  return {
    probe: createFfprobeReelProbe({ runner, ffprobe }),
    scenes: createFfmpegSceneScorer({ runner, ffmpeg }),
    frames: createFfmpegFrameSampler({ runner, ffmpeg }),
    audio: createFfmpegAudioDecoder({ runner, ffmpeg }),
    captionText: createUnavailableCaptionText(),
    ...(options.settings ? { settings: options.settings } : {}),
  };
}
