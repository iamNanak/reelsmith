import { rename, writeFile } from 'node:fs/promises';
import {
  buildTimeline,
  engineError,
  err,
  ok,
  type EngineError,
  type Result,
} from '@reelsmith/schema';
import { draftFrames } from '../../domain/draft-window.js';
import type {
  DraftAudio,
  DraftRenderer,
  DraftVideo,
  DraftVideoRequest,
} from '../../ports/draft-renderer.port.js';

const ABORTED = engineError('ABORTED', 'Render was cancelled.');
const FAKE_RATE = { num: 30, den: 1 };
const FAKE_VIDEO_MIME = 'video/mp4; codecs="avc1.64002A"';
const AUDIO_MIME = 'audio/mp4; codecs="mp4a.40.2"';
/** aac_at's encoder delay at 48 kHz, as the real master reports it. */
const FAKE_PRIMING_SEC = 2112 / 48_000;

/** Writes `text` through a `.part` file, as the real encoders do. */
async function writePlaceholder(outPath: string, text: string): Promise<void> {
  const part = `${outPath}.part`;
  await writeFile(part, text);
  await rename(part, outPath);
}

async function fakeVideo(req: DraftVideoRequest): Promise<Result<DraftVideo, EngineError>> {
  if (req.signal?.aborted === true) return err(ABORTED);
  const durationMs = buildTimeline(req.plan, req.analysis).durationMs;
  const frameCount = Math.round((durationMs * FAKE_RATE.num) / (1000 * FAKE_RATE.den));
  const window = draftFrames({ ...req, frameCount, rate: FAKE_RATE });
  if (!window.ok) return window;
  const { indices, fps, startMs, endMs } = window.value;
  await writePlaceholder(req.outPath, 'reelsmith fake draft (not a video)\n');
  const firstFrame = indices[0] ?? 0;
  return ok({ firstFrame, frameCount: indices.length, fps, startMs, endMs, mime: FAKE_VIDEO_MIME });
}

/** Placeholder files on the real frame rules over a 30 fps grid of the plan's timeline. */
export function createFakeDraftRenderer(): DraftRenderer {
  return {
    video: fakeVideo,
    audio: async (req): Promise<Result<DraftAudio, EngineError>> => {
      if (req.signal?.aborted === true) return err(ABORTED);
      await writePlaceholder(req.outPath, 'reelsmith fake audio master (not audio)\n');
      return ok({ mime: AUDIO_MIME, primingSec: FAKE_PRIMING_SEC });
    },
  };
}
