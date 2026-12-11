import { ok, type EngineError, type Result } from '@reelsmith/schema';
import { reelAudioCommand } from '../domain/reel-audio-command.js';
import type { EncoderDeps } from './output-checks.js';
import { prepareReelAudio, type ReelAudioRequest } from './reel-audio-prep.js';
import { runTool } from './run-tool.js';

export type { ReelAudioRequest } from './reel-audio-prep.js';

/** MediaSource type of the audio master: AAC-LC in MP4. */
export const AUDIO_MASTER_MIME = 'audio/mp4; codecs="mp4a.40.2"';

/**
 * The reel's whole mixed, levelled, loudness-normalised audio alone, as a fragmented m4a at
 * `outPath` (written as `.part`, renamed when ffmpeg succeeds, removed when it fails or is
 * aborted). The draft preview plays every draft window over this one continuous track.
 */
export async function renderReelAudio(
  deps: EncoderDeps,
  req: ReelAudioRequest,
): Promise<Result<{ outputPath: string; mime: string }, EngineError>> {
  const prepared = await prepareReelAudio(deps, req);
  if (!prepared.ok) return prepared;
  const partPath = `${req.outPath}.part`;
  const { audio, loudness } = prepared.value;
  const args = reelAudioCommand({ audio, loudness, encoder: deps.encoders.audio, partPath });
  const options = req.signal === undefined ? {} : { options: { signal: req.signal } };
  const run = await runTool(deps, { tool: 'ffmpeg', args, ...options });
  if (!run.ok) {
    await deps.fs.remove(partPath);
    return run;
  }
  await deps.fs.rename(partPath, req.outPath);
  req.onProgress?.({ stage: 'done', percent: 100 });
  return ok({ outputPath: req.outPath, mime: AUDIO_MASTER_MIME });
}
