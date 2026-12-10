import type { ServerConfig } from '../domain/config.js';
import type {
  AssetCatalog,
  MusicLibrary,
  SlotValidator,
  StyleCatalog,
  VisualCatalog,
} from '../ports/catalog.port.js';
import type { Clock } from '../ports/clock.port.js';
import type { FrameGrabber } from '../ports/frame-grabber.port.js';
import type { Logger } from '../ports/logger.port.js';
import type { AssetInstaller } from '../ports/asset-installer.port.js';
import type { ClipStore } from '../ports/clip-store.port.js';
import type { ClipCutter } from '../ports/clip-cutter.port.js';
import type { FaceTrackReader, LoudnessScanner } from '../ports/clip-signals.port.js';
import type { ShotScanner } from '../ports/shot-scanner.port.js';
import type { StyleLearner } from '../ports/style-learner.port.js';
import type { SubtitleMaker } from '../ports/subtitle-maker.port.js';
import type { FileInspector, Hasher, WorkStore } from '../ports/work-store.port.js';
import type { AnalyzeDeps } from './analyze-clip.js';
import type { CloneDeps } from './clone-style.js';
import type { JobQueue } from './job-queue.js';
import type { PlanEditDeps } from './plan-edit.js';
import type { RenderDeps } from './render-reel.js';
import type { StoryDeps } from './story.js';

/** Everything the MCP tools need, built once by the composition root (container.ts). */
export interface Services extends AnalyzeDeps, PlanEditDeps, RenderDeps, CloneDeps, StoryDeps {
  readonly config: ServerConfig;
  readonly logger: Logger;
  readonly clock: Clock;
  readonly queue: JobQueue;
  readonly work: WorkStore;
  readonly files: FileInspector;
  readonly hasher: Hasher;
  readonly grabber: FrameGrabber;
  readonly styles: StyleCatalog;
  readonly music: MusicLibrary;
  readonly validator: SlotValidator;
  readonly assets: AssetCatalog;
  readonly visuals: VisualCatalog;
  readonly learner: StyleLearner;
  readonly installer: AssetInstaller;
  /** Subtitle text from a plan; both real and fake mode provide it. */
  readonly subtitleMaker?: SubtitleMaker;
  readonly clips: ClipStore;
  /** Shots and keyframes for find_clips; both real and fake mode provide it. */
  readonly shotScanner?: ShotScanner;
  /** The source's loudness for find_clips' Energy grade; none → Energy is not scored. */
  readonly loudness?: LoudnessScanner;
  /** Face tracks for find_clips' Visual grade; none → faces are unknown. */
  readonly faceTracks?: FaceTrackReader;
  /** Cuts a long source's clip out for clip_to_plan; both real and fake mode provide it. */
  readonly cutter?: ClipCutter;
}
