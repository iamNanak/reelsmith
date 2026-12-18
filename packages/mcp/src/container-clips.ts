/**
 * Leaf of the composition root: the parts the reel renderer, the draft renderer and the project
 * exporter are built from, and the clip-aware render. Nothing here imports container-real.ts or
 * container-draft.ts.
 */
import {
  BUNDLED_ASSETS_DIR,
  type Encode,
  type FrameSink,
  type FrameSource,
  type MusicLibrary as EncodeMusicLibrary,
} from '@reelsmith/encode';
import type { WorkFs } from '@reelsmith/platform';
import type { Renderer } from '@reelsmith/render';
import { pickEmojiPops } from '@reelsmith/viz';
import { createNodeFileInspector } from './adapters/node-file-inspector.adapter.js';
import { createFolderAssetCatalog } from './adapters/real/folder-asset-catalog.adapter.js';
import type { ReelEngines } from './adapters/real/real-reel-engines.js';
import { renderBeats } from './adapters/real/render-beats.js';
import { brollMediaForRender } from './application/broll-media.js';
import { faceTrackPathIn, maskPathIn, shotChangesIn } from './container-real-analyze.js';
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

/** How the render's B-roll clip readers read; encode's `ClipFramesOptions` by shape. */
export interface ClipReadOptions {
  /** Infinity: always read forward, so a frame never depends on where the render started. */
  readonly maxSkipFrames?: number;
}

/**
 * Video B-roll decoders live for one render and stop with it; caption pages break at shots;
 * data visuals land on the music's beats (`music`: the catalogue, for every caller alike).
 */
export function renderWithClips(
  encode: Encode,
  renderer: Renderer,
  options: {
    readonly workDir: string;
    readonly music: Pick<EncodeMusicLibrary, 'list'>;
    readonly clipOptions?: ClipReadOptions;
  },
): Renderer['render'] {
  return async (req) => {
    const shots = await shotChangesIn(req.analysis, options.workDir);
    const beats = renderBeats(options.music, req);
    const clips = encode.openClipFrames(req.signal, options.clipOptions);
    try {
      return await renderer.render({ ...req, ...shots, ...beats, clips });
    } finally {
      await clips.close();
    }
  };
}

/** The engine calls the reel renderer joins. */
export function reelEngines(parts: ReelParts): ReelEngines<FrameSource, FrameSink> {
  const { encode, renderer, workDir, music } = parts;
  return {
    ...sharedEngines(parts),
    openReelEncoder: (req) => encode.openReelEncoder(req),
    render: renderWithClips(encode, renderer, { workDir, music }),
  };
}

/** The engine calls the reel and the draft renderer share: all but the encoder and render. */
export function sharedEngines(
  parts: ReelParts,
): Omit<ReelEngines<FrameSource, FrameSink>, 'openReelEncoder' | 'render'> {
  const { encode, renderer, music, fs, workDir } = parts;
  // B-roll files are inspected and probed again at render: one deleted or changed since
  // plan_edit fails the render with its code, or is drawn as it is now.
  const broll = { files: createNodeFileInspector(), probe: parts.brollProbe };
  const sounds = createFolderAssetCatalog(BUNDLED_ASSETS_DIR);
  return {
    openSourceFrames: (req) => encode.openSourceFrames(req),
    musicPath: (trackId) => music.trackPath(trackId),
    validateStyleSlots: (plan, analysis) => renderer.validateStyleSlots(plan, analysis),
    brollSounds: async (plan, analysis) => {
      const ids = (await sounds.listSounds()).map((sound) => sound.id);
      return renderer.brollSounds(plan, analysis, ids);
    },
    probeBroll: (plan, signal) => brollMediaForRender(broll, plan, signal),
    maskPath: (analysis) => maskPathIn(analysis, workDir),
    faceTrackPath: (analysis) => faceTrackPathIn(analysis, workDir),
    emojiPops: (words, overrides) => pickEmojiPops(words, { overrides }),
    exists: (path) => fs.exists(path),
    remove: (path) => fs.remove(path),
  };
}
