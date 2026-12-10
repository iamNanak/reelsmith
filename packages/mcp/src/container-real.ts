/**
 * Composition root, real half: wires @reelsmith/analyze, encode, render, viz, clone and
 * platform into the engine ports. Only container.ts calls this. A missing or unfit ffmpeg is
 * the one start-up failure (every tool then answers TOOL_MISSING); a missing whisper model or
 * whisper-cli is reported by analyze when it runs (MODEL_MISSING / TOOL_MISSING with the hint),
 * and a missing Vision helper or ONNX model only costs the person mask or face track (a warning
 * the analyze tool shows, with the fetch command).
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNodeLoudnessScanner, createNodeShotScanner } from '@reelsmith/analyze';
import { createCloner, createNodeCloneDeps } from '@reelsmith/clone';
import {
  BUNDLED_ASSETS_DIR,
  createEncode,
  createFolderMusicLibrary,
  createNodeOutputFs,
  type Encode,
  type MusicLibrary as EncodeMusicLibrary,
} from '@reelsmith/encode';
import {
  createNodeProcessRunner,
  createNodeWorkFs,
  findBinary,
  type WorkFs,
} from '@reelsmith/platform';
import { createRenderer, type Renderer } from '@reelsmith/render';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { visualFrame } from '@reelsmith/viz';
import { createEncodeMusicLibrary } from './adapters/real/encode-music-library.adapter.js';
import { createRealBackdropMaker } from './adapters/real/real-backdrop-maker.adapter.js';
import { createFolderAssetCatalog } from './adapters/real/folder-asset-catalog.adapter.js';
import { createRealFrameGrabber } from './adapters/real/real-frame-grabber.adapter.js';
import { createRealReelRenderer } from './adapters/real/real-reel-renderer.adapter.js';
import { createRealShareCopier } from './adapters/real/real-share-copier.adapter.js';
import { createRealClipCutter } from './adapters/real/real-clip-cutter.adapter.js';
import { createRealShotScanner } from './adapters/real/real-shot-scanner.adapter.js';
import { createRealLoudnessScanner } from './adapters/real/real-loudness-scanner.adapter.js';
import { createFsFaceTrackReader } from './adapters/fs-face-track-reader.adapter.js';
import { createRenderSubtitleMaker } from './adapters/real/render-subtitle-maker.adapter.js';
import { createRealSlotValidator } from './adapters/real/real-slot-validator.adapter.js';
import { createRealStyleCatalog } from './adapters/real/real-style-catalog.adapter.js';
import { createRealStyleLearner } from './adapters/real/real-style-learner.adapter.js';
import { createVizVisualCatalog } from './adapters/viz-visual-catalog.adapter.js';
import { assetDirsFor } from './container-assets.js';
import { createRealAnalyzer, faceTrackPathIn, maskPathIn } from './container-real-analyze.js';
import type { BackdropMaker } from './ports/backdrop-maker.port.js';
import type {
  AssetCatalog,
  MusicLibrary,
  SlotValidator,
  StyleCatalog,
  VisualCatalog,
} from './ports/catalog.port.js';
import type { ClipAnalyzer } from './ports/clip-analyzer.port.js';
import type { FrameGrabber } from './ports/frame-grabber.port.js';
import type { Logger } from './ports/logger.port.js';
import type { ReelRenderer } from './ports/reel-renderer.port.js';
import type { ShareCopier } from './ports/share-copier.port.js';
import type { ClipCutter } from './ports/clip-cutter.port.js';
import type { ShotScanner } from './ports/shot-scanner.port.js';
import type { FaceTrackReader, LoudnessScanner } from './ports/clip-signals.port.js';
import type { SubtitleMaker } from './ports/subtitle-maker.port.js';
import type { StyleLearner } from './ports/style-learner.port.js';

/** The engine ports; fake and real mode each provide all of them. */
export interface EngineAdapters {
  readonly analyzer: ClipAnalyzer;
  readonly renderer: ReelRenderer;
  readonly grabber: FrameGrabber;
  readonly validator: SlotValidator;
  readonly styles: StyleCatalog;
  readonly music: MusicLibrary;
  readonly assets: AssetCatalog;
  readonly visuals: VisualCatalog;
  readonly learner: StyleLearner;
  /** Story mode's no-footage clip (encode's makeBackdrop). */
  readonly backdrops: BackdropMaker;
  /** The under-28 MB copy of a big reel (encode's makeShareCopy); none → no share copies. */
  readonly shareCopier?: ShareCopier;
  /** SRT/VTT text from a plan (render's subtitlesFor); none → no subtitle export. */
  readonly subtitleMaker?: SubtitleMaker;
  /** Shots and keyframes (analyze's scdet scanner); none → clips have no scenes. */
  readonly shotScanner?: ShotScanner;
  /** Loudness per 50 ms (analyze's scanner); none → find_clips scores no Energy. */
  readonly loudness?: LoudnessScanner;
  /** face-track.json of an analysis; none → find_clips treats faces as unknown. */
  readonly faceTracks?: FaceTrackReader;
  /** Cuts a long source's clip into its own file (encode's cutSpan); none → no long sources. */
  readonly cutter?: ClipCutter;
}

type Env = Readonly<Record<string, string | undefined>>;

export interface RealEngineOptions {
  readonly env: Env;
  readonly homeDir: string;
  /** `<REELSMITH_HOME>/.work`: analyses (and person masks) live here. */
  readonly workDir: string;
  readonly logger: Logger;
  /** Defaults to platform's findBinary (PATH, /opt/homebrew/bin, /usr/local/bin). */
  readonly findBinary?: BinaryLookup;
  /** The OS, for picking the person masker; defaults to process.platform. */
  readonly platform?: NodeJS.Platform;
}

export type BinaryLookup = (name: string, env: NodeJS.ProcessEnv) => Promise<string | undefined>;

/** Builds the real engine, or the TOOL_MISSING error every tool should answer with. */
export async function createRealEngine(
  options: RealEngineOptions,
): Promise<Result<EngineAdapters, EngineError>> {
  const fs = createNodeWorkFs();
  const encode = await openEncode(options, fs);
  if (!encode.ok) {
    return encode;
  }
  const toolchain = await encode.value.checkToolchain();
  if (!toolchain.ok) {
    return toolchain;
  }
  const stylesDir = stylesDirFrom(options.env);
  options.logger.info('real engine ready', { ffmpeg: toolchain.value.ffmpegVersion, stylesDir });
  // viz's frame function is pure; render paints the display lists it returns (0007).
  // Font families downloaded with install_assets are read from the asset store's folder.
  const installedFontsDir = assetDirsFor(options.env, options.homeDir).fonts;
  const renderer = createRenderer({ stylesDir, visualFrames: visualFrame, installedFontsDir });
  // CC0 music is installed on demand (install_assets) into the asset store's music folder.
  const music = createFolderMusicLibrary({
    musicDir: assetDirsFor(options.env, options.homeDir).music,
  });
  const parts = { encode: encode.value, renderer, music, fs, workDir: options.workDir };
  return ok({
    analyzer: await createRealAnalyzer(options),
    renderer: reelRenderer(parts),
    grabber: createRealFrameGrabber(encode.value),
    validator: createRealSlotValidator(renderer),
    styles: createRealStyleCatalog(renderer),
    music: createEncodeMusicLibrary(music),
    assets: createFolderAssetCatalog(BUNDLED_ASSETS_DIR),
    visuals: createVizVisualCatalog({ captionBox: renderer.captionBox }),
    learner: createRealStyleLearner(createCloner(await createNodeCloneDeps())),
    backdrops: createRealBackdropMaker(encode.value, fs),
    shareCopier: createRealShareCopier(encode.value),
    subtitleMaker: createRenderSubtitleMaker(),
    shotScanner: createRealShotScanner(await createNodeShotScanner(), options.workDir),
    loudness: createRealLoudnessScanner(await createNodeLoudnessScanner(), options.workDir),
    faceTracks: createFsFaceTrackReader(options.workDir),
    cutter: createRealClipCutter(encode.value),
  });
}

async function openEncode(
  options: RealEngineOptions,
  fs: WorkFs,
): Promise<Result<Encode, EngineError>> {
  const lookup = options.findBinary ?? findBinary;
  const [ffmpegPath, ffprobePath] = await Promise.all([
    lookup('ffmpeg', { ...options.env }),
    lookup('ffprobe', { ...options.env }),
  ]);
  if (ffmpegPath === undefined || ffprobePath === undefined) {
    return err(
      engineError(
        'TOOL_MISSING',
        'Reelsmith needs ffmpeg and ffprobe, and they were not found on PATH, in /opt/homebrew/bin or in /usr/local/bin.',
        'Install them with: brew install ffmpeg — then restart the agent app so the Reelsmith server starts again.',
      ),
    );
  }
  const runner = createNodeProcessRunner();
  return ok(createEncode({ runner, ffmpegPath, ffprobePath, fs: createNodeOutputFs(fs) }));
}

function reelRenderer(parts: {
  encode: Encode;
  renderer: Renderer;
  music: EncodeMusicLibrary;
  fs: WorkFs;
  workDir: string;
}): ReelRenderer {
  const { encode, renderer, music, fs, workDir } = parts;
  return createRealReelRenderer({
    openSourceFrames: (req) => encode.openSourceFrames(req),
    openReelEncoder: (req) => encode.openReelEncoder(req),
    musicPath: (trackId) => music.trackPath(trackId),
    render: (req) => renderer.render(req),
    validateStyleSlots: (plan, analysis) => renderer.validateStyleSlots(plan, analysis),
    maskPath: (analysis) => maskPathIn(analysis, workDir),
    faceTrackPath: (analysis) => faceTrackPathIn(analysis, workDir),
    exists: (path) => fs.exists(path),
    remove: (path) => fs.remove(path),
  });
}

/**
 * Where styles are read from: REELSMITH_STYLES_DIR, else the repo's `styles/` folder (three
 * folders up from this file, in src/ or dist/). There is deliberately no fallback to render's
 * test fixtures: a test style must never show up in a real style list. Tests and the smoke
 * command point REELSMITH_STYLES_DIR at packages/render/test/fixtures/static-style instead.
 */
function stylesDirFrom(env: Env): string {
  const fromEnv = env['REELSMITH_STYLES_DIR'];
  if (fromEnv !== undefined && fromEnv.trim() !== '') {
    return resolve(fromEnv);
  }
  return fileURLToPath(new URL('../../../styles/', import.meta.url));
}
