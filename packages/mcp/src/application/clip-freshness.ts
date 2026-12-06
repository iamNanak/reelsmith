import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { FileInspector, StoredAnalysis } from '../ports/work-store.port.js';

/**
 * Has the clip changed since it was analysed? Word indexes and times in a plan only make sense
 * for the exact file that was analysed. Cheap check first (size and modification time), then
 * the content hash, so a copy or a touched-but-identical file still counts as the same clip.
 */
export async function checkClipFresh(
  files: FileInspector,
  stored: StoredAnalysis,
): Promise<Result<void, EngineError>> {
  const { media } = stored.analysis;
  const facts = await files.inspect(media.path);
  if (!facts.ok) {
    return err(
      engineError(
        'CLIP_CHANGED',
        `The analysed clip ${media.path} cannot be read any more (${facts.error.message}).`,
        'Put the clip back, or run analyze on its new location and rewrite the plan with the new analysisId.',
      ),
    );
  }
  if (
    facts.value.sizeBytes === stored.stamp.sizeBytes &&
    facts.value.mtimeMs === stored.stamp.mtimeMs
  ) {
    return ok(undefined);
  }
  const same =
    facts.value.sizeBytes === media.sizeBytes && (await files.sha256(media.path)) === media.sha256;
  return same ? ok(undefined) : err(clipChanged(media.path));
}

function clipChanged(path: string): EngineError {
  return engineError(
    'CLIP_CHANGED',
    `The clip ${path} changed after it was analysed, so the plan's word indexes no longer match it.`,
    `Run analyze on ${path} again and rewrite the plan with the new analysisId.`,
  );
}
