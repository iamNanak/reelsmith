/** Composition root, fake half: deterministic engine adapters that need no binaries. */
import { fileURLToPath } from 'node:url';
import { findBinary } from '@reelsmith/platform';
import { createFakeBackdropMaker } from './adapters/fakes/fake-backdrop-maker.adapter.js';
import { createFakeBrollProbe } from './adapters/fakes/fake-broll-probe.js';
import { createFakeClipAnalyzer } from './adapters/fakes/fake-clip-analyzer.adapter.js';
import { createFakeClipCutter } from './adapters/fakes/fake-clip-cutter.adapter.js';
import { createFakeGrayFrames } from './adapters/fakes/fake-gray-frames.adapter.js';
import { createFakeSourceInspector } from './adapters/fakes/fake-clip-inspector.adapter.js';
import {
  createFakeAssetCatalog,
  createFakeFrameGrabber,
  createFakeMusicLibrary,
  createFakeSlotValidator,
  createFakeStyleCatalog,
} from './adapters/fakes/fake-engine.adapter.js';
import { createFakeLoudnessScanner } from './adapters/fakes/fake-loudness-scanner.adapter.js';
import { createFakeProjectExporter } from './adapters/fakes/fake-project-exporter.adapter.js';
import { createFakeReelRenderer } from './adapters/fakes/fake-reel-renderer.adapter.js';
import { createFakeShareCopier } from './adapters/fakes/fake-share-copier.adapter.js';
import { createFakeShotScanner } from './adapters/fakes/fake-shot-scanner.adapter.js';
import { createFakeStyleLearner } from './adapters/fakes/fake-style-learner.adapter.js';
import { createFakeSubtitleMaker } from './adapters/fakes/fake-subtitle-maker.adapter.js';
import { createFsFaceTrackReader } from './adapters/fs-face-track-reader.adapter.js';
import { createVizVisualCatalog } from './adapters/viz-visual-catalog.adapter.js';
import type { EngineAdapters } from './container-real.js';
import type { AssetInstaller } from './ports/asset-installer.port.js';
import type { Clock } from './ports/clock.port.js';
import type { FileInspector, WorkStore } from './ports/work-store.port.js';

export async function fakeAdapters(req: {
  stepMs: number;
  infra: {
    files: FileInspector;
    clock: Clock;
    work: WorkStore;
    installer: AssetInstaller;
  };
}): Promise<EngineAdapters> {
  const { stepMs, infra } = req;
  const ffmpegPath = await findBinary('ffmpeg');
  return {
    analyzer: createFakeClipAnalyzer({
      examplePath: exampleAnalysisPath(),
      files: infra.files,
      clock: infra.clock,
      stepMs,
    }),
    renderer: createFakeReelRenderer({
      clock: infra.clock,
      stepMs,
      steps: 20,
      ...(ffmpegPath === undefined ? {} : { ffmpegPath }),
    }),
    ...stateless(),
    music: createFakeMusicLibrary(infra.installer),
    visuals: createVizVisualCatalog(),
    shotScanner: createFakeShotScanner({ workDir: infra.work.workDir }),
    faceTracks: createFsFaceTrackReader(infra.work.workDir),
  };
}

/** The fakes that need nothing from the machine. */
function stateless(): Omit<
  EngineAdapters,
  'analyzer' | 'renderer' | 'music' | 'visuals' | 'shotScanner' | 'faceTracks'
> {
  return {
    grabber: createFakeFrameGrabber(),
    validator: createFakeSlotValidator(),
    styles: createFakeStyleCatalog(),
    assets: createFakeAssetCatalog(),
    learner: createFakeStyleLearner(),
    backdrops: createFakeBackdropMaker(),
    brollProbe: createFakeBrollProbe(),
    shareCopier: createFakeShareCopier(),
    subtitleMaker: createFakeSubtitleMaker(),
    projectExporter: createFakeProjectExporter(),
    loudness: createFakeLoudnessScanner(),
    cutter: createFakeClipCutter(),
    clipInspector: createFakeSourceInspector(),
    grayFrames: createFakeGrayFrames(),
  };
}

/** docs/examples/billboard-analysis.json, four folders up from src/ or dist/. */
function exampleAnalysisPath(): string {
  return fileURLToPath(
    new URL('../../../docs/examples/billboard-analysis.json', new URL('.', import.meta.url)),
  );
}
