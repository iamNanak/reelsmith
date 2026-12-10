import type { EngineError, Result } from '@reelsmith/schema';
import type { BrollMedia, BrollProbe, BrollProbeRequest } from '../../ports/broll-probe.port.js';

/** The slice of @reelsmith/encode's `Encode` this adapter uses. */
export interface BrollProbeEngine {
  probeBroll(
    req: BrollProbeRequest & { readonly workDir: string },
  ): Promise<Result<BrollMedia, EngineError>>;
}

/** BrollProbe on encode's `probeBroll`; HEIC pictures convert once into `<workDir>/broll-cache`. */
export function createEncodeBrollProbe(engine: BrollProbeEngine, workDir: string): BrollProbe {
  return { probe: (req) => engine.probeBroll({ ...req, workDir }) };
}
