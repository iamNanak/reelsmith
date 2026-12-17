/**
 * Composition root, B-roll research part: research records in the work folder, ffmpeg for QC
 * frames, and the user's own yt-dlp for approved downloads (never bundled); fakes in fake mode.
 */
import { join } from 'node:path';
import { createNodeProcessRunner, findBinary } from '@reelsmith/platform';
import {
  createFakeDownloader,
  createFakeFramePixels,
} from './adapters/fakes/fake-broll-research.js';
import { createFfmpegFramePixels } from './adapters/research/ffmpeg-frame-pixels.adapter.js';
import { createFsResearchStore } from './adapters/research/fs-research-store.adapter.js';
import { createYtDlpDownloader } from './adapters/research/ytdlp-downloader.adapter.js';
import type { BrollResearchKit, FramePixels } from './ports/broll-research.port.js';

export function createResearchKit(options: {
  readonly real: boolean;
  readonly home: string;
  readonly env: Readonly<Record<string, string | undefined>>;
}): BrollResearchKit {
  const store = createFsResearchStore(join(options.home, '.work'));
  if (!options.real)
    return { store, pixels: createFakeFramePixels(), downloader: createFakeDownloader() };
  const runner = createNodeProcessRunner();
  const lookup = (name: string) => findBinary(name, { ...options.env });
  return {
    store,
    pixels: createFfmpegFramePixels({ runner, findBinary: lookup }),
    downloader: createYtDlpDownloader({ runner, findBinary: lookup }),
  };
}

/** The kit plus the reel frame reader for output QA, in real mode only: fake reels have no frames. */
export function withReelPixels<K extends { brollResearch?: { pixels: FramePixels } }>(
  kit: K,
  mode: 'real' | 'fake',
): K & { framePixels?: FramePixels } {
  const pixels = kit.brollResearch?.pixels;
  return mode === 'real' && pixels !== undefined ? { ...kit, framePixels: pixels } : kit;
}
