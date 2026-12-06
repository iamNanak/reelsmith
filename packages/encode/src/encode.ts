import type { EngineError, Result } from '@reelsmith/schema';
import { createFfprobeSourceProbe } from './adapters/ffprobe-source-probe.adapter.js';
import { checkToolchain } from './application/check-toolchain.js';
import {
  encodeSourceReel,
  type SourceReelRequest,
  type SourceReelResult,
} from './application/encode-source-reel.js';
import type { ToolDeps } from './application/run-tool.js';
import type { ToolchainInfo } from './domain/toolchain.js';
import type { OutputFs } from './ports/output-fs.port.js';

export interface EncodeDeps extends ToolDeps {
  readonly fs: OutputFs;
}

export interface Encode {
  checkToolchain(signal?: AbortSignal): Promise<Result<ToolchainInfo, EngineError>>;
  /** Clip + cuts → finished reel without a render pass (also the fallback path). */
  encodeSourceReel(req: SourceReelRequest): Promise<Result<SourceReelResult, EngineError>>;
}

/**
 * Binds encode's use cases to their dependencies. Called once by the mcp composition root
 * with platform's ProcessRunner, binary paths from findBinary, and an OutputFs.
 */
export function createEncode(deps: EncodeDeps): Encode {
  const probe = createFfprobeSourceProbe(deps);
  return {
    checkToolchain: (signal) => checkToolchain(deps, signal),
    encodeSourceReel: (req) => encodeSourceReel({ ...deps, probe }, req),
  };
}
