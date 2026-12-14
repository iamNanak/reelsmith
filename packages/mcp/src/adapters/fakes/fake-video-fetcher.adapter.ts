import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { downloaderMissing } from '../../domain/ytdlp-errors.js';
import type { VideoInfo } from '../../domain/video-probe.js';
import type {
  DownloadProgress,
  VideoDownloadRequest,
  VideoDownloadResult,
  VideoFetcher,
} from '../../ports/video-fetcher.port.js';

type DownloadOptions = { signal?: AbortSignal; onProgress?: (p: DownloadProgress) => void };

export interface FakeVideoFetcherOptions {
  readonly info?: Partial<VideoInfo>;
  readonly probeError?: EngineError;
  readonly downloadError?: EngineError;
  /** Pretends yt-dlp is not installed. */
  readonly missing?: boolean;
  /** Pretends ffmpeg is not installed (low quality, no ranges). */
  readonly noFfmpeg?: boolean;
}

/** The placeholder file says how long the video it stands for is; the fake inspector reads it. */
export const FAKE_VIDEO_MARK = 'fake video, durationMs=';

function fakeLengthMs(info: VideoInfo, range: VideoDownloadRequest['range']): number {
  return Math.round((range === undefined ? info.durationSec : range.toSec - range.fromSec) * 1000);
}

const STEPS = [10, 40, 70, 95];

const DEFAULT_INFO: VideoInfo = {
  videoId: 'dY7Gt90_O98',
  title: 'Test video',
  channel: 'Test channel',
  durationSec: 343,
  liveStatus: 'not_live',
  availability: 'public',
  ageLimit: 0,
  estimatedBytes: 94_424_810,
};

const aborted = () => err(engineError('ABORTED', 'The download was cancelled.'));

const needsFfmpeg = () =>
  engineError(
    'LINK_RANGE_NEEDS_FFMPEG',
    'Downloading only part of a video needs ffmpeg.',
    'Install ffmpeg (macOS: brew install ffmpeg), or download the whole video.',
  );

/** The reasons a download is refused before anything is written. */
function refusal(
  options: FakeVideoFetcherOptions,
  range: VideoDownloadRequest['range'],
): EngineError | undefined {
  if (options.missing === true) return downloaderMissing();
  if (range !== undefined && options.noFfmpeg === true) return needsFfmpeg();
  return options.downloadError;
}

async function fakeDownload(
  setup: { options: FakeVideoFetcherOptions; info: VideoInfo },
  req: VideoDownloadRequest,
  opts: DownloadOptions = {},
): Promise<Result<VideoDownloadResult, EngineError>> {
  const { options, info } = setup;
  const refused = refusal(options, req.range);
  if (refused !== undefined) return err(refused);
  for (const percent of STEPS) {
    if (opts.signal?.aborted === true) return aborted();
    opts.onProgress?.({ stage: 'downloading', percent });
  }
  if (opts.signal?.aborted === true) return aborted();
  opts.onProgress?.({ stage: 'merging' });
  await mkdir(req.folder, { recursive: true });
  const path = join(req.folder, `${req.videoId}.mp4`);
  await writeFile(path, `${FAKE_VIDEO_MARK}${String(fakeLengthMs(info, req.range))}`);
  return ok({ path, lowQuality: options.noFfmpeg === true });
}

/** Pretends yt-dlp is installed: probes a canned video and writes a placeholder file. */
export function createFakeVideoFetcher(options: FakeVideoFetcherOptions = {}): VideoFetcher {
  const info: VideoInfo = { ...DEFAULT_INFO, ...options.info };
  const missing = options.missing === true ? err(downloaderMissing()) : undefined;
  return {
    available: () =>
      Promise.resolve(
        missing ??
          ok({
            program: 'yt-dlp',
            version: 'fake',
            ...(options.noFfmpeg === true ? {} : { ffmpeg: 'ffmpeg' }),
          }),
      ),
    probe: (_url, opts) => {
      if (missing !== undefined) return Promise.resolve(missing);
      if (opts?.signal?.aborted === true) return Promise.resolve(aborted());
      return Promise.resolve(options.probeError ? err(options.probeError) : ok(info));
    },
    download: (req, opts) => fakeDownload({ options, info }, req, opts),
  };
}
