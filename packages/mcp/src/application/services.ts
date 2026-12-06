import type { ServerConfig } from '../domain/config.js';
import type { MusicLibrary, SlotValidator, StyleCatalog } from '../ports/catalog.port.js';
import type { Clock } from '../ports/clock.port.js';
import type { FrameGrabber } from '../ports/frame-grabber.port.js';
import type { Logger } from '../ports/logger.port.js';
import type { FileInspector, Hasher, WorkStore } from '../ports/work-store.port.js';
import type { AnalyzeDeps } from './analyze-clip.js';
import type { JobQueue } from './job-queue.js';
import type { PlanEditDeps } from './plan-edit.js';
import type { RenderDeps } from './render-reel.js';

/** Everything the MCP tools need, built once by the composition root (container.ts). */
export interface Services extends AnalyzeDeps, PlanEditDeps, RenderDeps {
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
}
