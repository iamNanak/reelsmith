import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { aacPrimingSamples } from '../domain/encoder-args.js';
import { SAMPLE_RATE } from '../domain/rational.js';
import { reelAudioCommand } from '../domain/reel-audio-command.js';
import type { EncoderDeps } from './output-checks.js';
import { prepareReelAudio, type ReelAudioRequest } from './reel-audio-prep.js';
import { runTool } from './run-tool.js';

export type { ReelAudioRequest } from './reel-audio-prep.js';

/** MediaSource type of the audio master: AAC-LC in MP4. */
export const AUDIO_MASTER_MIME = 'audio/mp4; codecs="mp4a.40.2"';

export interface ReelAudioMaster {
  readonly outputPath: string;
  readonly mime: string;
  /**
   * The AAC encoder's delay at the start of the file. The fragmented file has no edit list to
   * hide it, so the player sets `timestampOffset = -primingSamples / sampleRate`.
   */
  readonly primingSamples: number;
  readonly sampleRate: number;
}

/** Moves the finished `.part` into place; on failure removes it and reports why. */
async function publish(deps: EncoderDeps, part: string, outPath: string) {
  try {
    await deps.fs.rename(part, outPath);
    return ok(outPath);
  } catch (cause) {
    await deps.fs.remove(part);
    const reason = cause instanceof Error ? cause.message : String(cause);
    return err(engineError('ENCODE_FAILED', `Could not save the reel's audio: ${reason}`));
  }
}

/**
 * The reel's whole mixed, levelled, loudness-normalised audio alone, as a fragmented m4a at
 * `outPath` (written as `.part`, renamed when ffmpeg succeeds, removed when it fails or is
 * aborted). The draft preview plays every draft window over this one continuous track.
 */
export async function renderReelAudio(
  deps: EncoderDeps,
  req: ReelAudioRequest,
): Promise<Result<ReelAudioMaster, EngineError>> {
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
  const saved = await publish(deps, partPath, req.outPath);
  if (!saved.ok) return saved;
  req.onProgress?.({ stage: 'done', percent: 100 });
  const primingSamples = aacPrimingSamples(deps.encoders.audio);
  const mime = AUDIO_MASTER_MIME;
  return ok({ outputPath: req.outPath, mime, primingSamples, sampleRate: SAMPLE_RATE });
}
