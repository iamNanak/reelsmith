import { join, resolve } from 'node:path';
import { findBinary } from '@reelsmith/platform';

export const VISION_HELPER_NAME = 'reelsmith-vision';

/** packages/analyze/{src,dist}/adapters → repo root. */
const REPO_ROOT = resolve(import.meta.dirname, '../../../..');

export interface HelperLookup {
  readonly env?: NodeJS.ProcessEnv;
  readonly repoRoot?: string;
}

/**
 * Where the Apple Vision helper is: REELSMITH_VISION_BIN, then the repo build
 * (native/vision/bin/reelsmith-vision), then PATH. Falls back to the bare name, so a missing
 * helper shows up as TOOL_MISSING when the masker runs.
 */
export async function findVisionHelper(lookup: HelperLookup = {}): Promise<string> {
  const env = lookup.env ?? process.env;
  const fromEnv = env.REELSMITH_VISION_BIN;
  if (fromEnv !== undefined && fromEnv !== '') return fromEnv;
  const repoBuild = join(lookup.repoRoot ?? REPO_ROOT, 'native/vision/bin', VISION_HELPER_NAME);
  return (
    (await findBinary(repoBuild, env)) ??
    (await findBinary(VISION_HELPER_NAME, env)) ??
    VISION_HELPER_NAME
  );
}
