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
} from '@reelsmith/encode';
import {
  createNodeProcessRunner,
  createNodeWorkFs,
  findBinary,
  type WorkFs,
} from '@reelsmith/platform';
import { builtInBrollTransitions, createRenderer, type Renderer } from '@reelsmith/render';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { emojiFileName, emojiPopFrame, pickEmojiPops, visualFrame } from '@reelsmith/viz';
import { createEncodeBrollClips } from './adapters/real/encode-broll-clips.adapter.js';
import { createEncodeBrollProbe } from './adapters/real/encode-broll-probe.adapter.js';
import { createEncodeClipInspector } from './adapters/real/encode-clip-inspector.adapter.js';
import { createFfmpegGrayFrames } from './adapters/real/ffmpeg-gray-frames.adapter.js';
import { createEncodeMusicLibrary } from './adapters/real/encode-music-library.adapter.js';
import { createRealBackdropMaker } from './adapters/real/real-backdrop-maker.adapter.js';
import { createFolderAssetCatalog } from './adapters/real/folder-asset-catalog.adapter.js';
import { createRealFrameGrabber } from './adapters/real/real-frame-grabber.adapter.js';
import { createRealReelRenderer } from './adapters/real/real-reel-renderer.adapter.js';
import { createRealProjectExporter } from './adapters/real/real-project-exporter.adapter.js';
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
import { reelEngines, renderWithClips, type ReelParts } from './container-clips.js';
import { realDraftAdapters } from './container-draft.js';
import { createRealAnalyzer, faceTrackPathIn, maskPathIn } from './container-real-analyze.js';
import type { BackdropMaker } from './ports/backdrop-maker.port.js';
import type { BrollProbe } from './ports/broll-probe.port.js';
import type {
  AssetCatalog,
  MusicLibrary,
  SlotValidator,
  StyleCatalog,
  VisualCatalog,
} from './ports/catalog.port.js';
import type { ClipAnalyzer } from './ports/clip-analyzer.port.js';
import type { ClipInspector } from './ports/clip-inspector.port.js';
import type { FrameGrabber } from './ports/frame-grabber.port.js';
import type { GrayFrameSampler } from './ports/gray-frames.port.js';
import type { Logger } from './ports/logger.port.js';
import type { DraftInputs } from './ports/draft-inputs.port.js';
import type { DraftRenderer } from './ports/draft-renderer.port.js';
import type { ReelRenderer } from './ports/reel-renderer.port.js';
import type { ProjectExporter } from './ports/project-exporter.port.js';
import type { ShareCopier } from './ports/share-copier.port.js';
import type { ClipCutter } from './ports/clip-cutter.port.js';
import type { ShotScanner } from './ports/shot-scanner.port.js';
import type { FaceTrackReader, LoudnessScanner } from './ports/clip-signals.port.js';
import type { SubtitleMaker } from './ports/subtitle-maker.port.js';
import type { StyleLearner } from './ports/style-learner.port.js';

const BUILT_IN_BROLL = builtInBrollTransitions();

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
  /** B-roll pictures and clips (encode's probeBroll; HEIC → PNG on macOS). */
  readonly brollProbe: BrollProbe;
  /** The under-28 MB copy of a big reel (encode's makeShareCopy); none → no share copies. */
  readonly shareCopier?: ShareCopier;
  /** SRT/VTT text from a plan (render's subtitlesFor); none → no subtitle export. */
  readonly subtitleMaker?: SubtitleMaker;
  /** Editor timelines and the graphics overlay (export_project); none → no project export. */
  readonly projectExporter?: ProjectExporter;
  /** Shots and keyframes (analyze's scdet scanner); none → clips have no scenes. */
  readonly shotScanner?: ShotScanner;
  /** Loudness per 50 ms (analyze's scanner); none → find_clips scores no Energy. */
  readonly loudness?: LoudnessScanner;
  /** face-track.json of an analysis; none → find_clips treats faces as unknown. */
  readonly faceTracks?: FaceTrackReader;
  /** Cuts a long source's clip into its own file (encode's cutSpan); none → no long sources. */
  readonly cutter?: ClipCutter;
  /** Video facts (encode's inspectClip): B-roll clips, and the length check of a downloaded video. */
  readonly clipInspector: ClipInspector;
  /** Small grey frames of the source (burned-in caption check); none → the check is skipped. */
  readonly grayFrames?: GrayFrameSampler;
  /** Draft windows and the audio master for the Studio preview; none → no drafts. */
  readonly draftRenderer?: DraftRenderer;
  /** What drafts depend on besides the plan (engine build, style, shots, sounds). */
  readonly draftInputs?: DraftInputs;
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

/** The real engine's reel parts (encode checked, render on its styles folder), or TOOL_MISSING. */
export async function openReelParts(
  options: RealEngineOptions,
): Promise<Result<{ parts: ReelParts; stylesDir: string }, EngineError>> {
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
  const renderer = rendererFor(options, encode.value, stylesDir);
  return ok({ parts: partsOf(options, { encode: encode.value, renderer, fs }), stylesDir });
}

/** Builds the real engine, or the TOOL_MISSING error every tool should answer with. */
export async function createRealEngine(
  options: RealEngineOptions,
): Promise<Result<EngineAdapters, EngineError>> {
  const opened = await openReelParts(options);
  if (!opened.ok) return opened;
  const { parts, stylesDir } = opened.value;
  const { encode, renderer, fs } = parts;
  return ok({
    analyzer: await createRealAnalyzer(options),
    ...reelAdapters(parts),
    ...(await realDraftAdapters(parts, stylesDir)),
    grabber: createRealFrameGrabber(encode),
    validator: createRealSlotValidator(renderer),
    styles: createRealStyleCatalog(renderer, { builtIn: BUILT_IN_BROLL, logger: options.logger }),
    music: createEncodeMusicLibrary(parts.music),
    assets: createFolderAssetCatalog(BUNDLED_ASSETS_DIR),
    visuals: createVizVisualCatalog({ captionBox: renderer.captionBox }),
    learner: createRealStyleLearner(createCloner(await createNodeCloneDeps())),
    backdrops: createRealBackdropMaker(encode, fs),
    brollProbe: parts.brollProbe,
    shareCopier: createRealShareCopier(encode),
    subtitleMaker: createRenderSubtitleMaker(),
    grayFrames: grayFramesFor(options),
    ...(await clipAdapters(encode, options.workDir)),
  });
}

/** The parts the reel, draft and project adapters are wired from. */
function partsOf(
  options: RealEngineOptions,
  built: { encode: Encode; renderer: Renderer; fs: WorkFs },
): ReelParts {
  // CC0 music is installed on demand (install_assets) into the asset store's music folder.
  const music = createFolderMusicLibrary({
    musicDir: assetDirsFor(options.env, options.homeDir).music,
  });
  const brollProbe = createEncodeBrollProbe(built.encode, options.workDir);
  return { ...built, music, workDir: options.workDir, brollProbe };
}

/** Everything that draws the reel: the render and the project export. */
function reelAdapters(parts: ReelParts) {
  return {
    renderer: createRealReelRenderer(reelEngines(parts)),
    projectExporter: projectExporter(parts),
  };
}

/** The source's grey frames through the user's ffmpeg, found as encode finds it. */
function grayFramesFor(options: RealEngineOptions): GrayFrameSampler {
  const lookup = options.findBinary ?? findBinary;
  const runner = createNodeProcessRunner();
  return createFfmpegGrayFrames({ runner, findBinary: (name) => lookup(name, { ...options.env }) });
}

/** Video B-roll facts, and the shots, loudness, face tracks and cuts of long sources' clips. */
async function clipAdapters(encode: Encode, workDir: string) {
  return {
    clipInspector: createEncodeClipInspector(encode),
    shotScanner: createRealShotScanner(await createNodeShotScanner(), workDir),
    loudness: createRealLoudnessScanner(await createNodeLoudnessScanner(), workDir),
    faceTracks: createFsFaceTrackReader(workDir),
    cutter: createRealClipCutter(encode),
  };
}

/**
 * viz's frame functions are pure; render paints the display lists they return (0007). Font
 * families and the emoji pack downloaded with install_assets are read from the asset store.
 */
/**
 * viz's frame function is pure; render paints the display lists it returns (0007). Font
 * families and the emoji pack downloaded with install_assets are read from the asset store's
 * folders; B-roll video clips are read by encode.
 */
function rendererFor(options: RealEngineOptions, encode: Encode, stylesDir: string): Renderer {
  const dirs = assetDirsFor(options.env, options.homeDir);
  return createRenderer({
    stylesDir,
    visualFrames: visualFrame,
    installedFontsDir: dirs.fonts,
    emojis: { frames: emojiPopFrame, dir: dirs.emoji, fileFor: emojiFileName },
    brollClips: createEncodeBrollClips(encode),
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

function projectExporter(
  parts: Pick<ReelParts, 'encode' | 'renderer' | 'fs' | 'workDir' | 'music'>,
): ProjectExporter {
  const { encode, renderer, fs, workDir, music } = parts;
  return createRealProjectExporter({
    openSourceFrames: (req) => encode.openSourceFrames(req),
    openOverlayEncoder: (req) => encode.openOverlayEncoder(req),
    render: renderWithClips(encode, renderer, { workDir, music }),
    maskPath: (analysis) => maskPathIn(analysis, workDir),
    faceTrackPath: (analysis) => faceTrackPathIn(analysis, workDir),
    emojiPops: (words, overrides) => pickEmojiPops(words, { overrides }),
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
