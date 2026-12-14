import { engineError, type EngineError, type PlanIssue } from '@reelsmith/schema';
import type { VideoInfo } from './video-probe.js';
import { rangeLabel, type SourceRange } from './time-range.js';
import { watchUrl } from './video-link.js';

/**
 * The longest video (or part) Reelsmith takes: just under 3 hours. analyze refuses 3 hours and
 * more (its MAX_SOURCE_MS, not exported), so this keeps a 1 s margin below it: a part of exactly
 * 3 hours is refused here, before the download, not after it by analyze.
 */
export const MAX_SOURCE_SEC = 3 * 60 * 60 - 1;

const GIB = 1024 ** 3;

/** `<videoId>.mp4`, or `<videoId> 60-80.mp4` for a part. */
export function sourceFileName(videoId: string, range?: SourceRange): string {
  return range === undefined
    ? `${videoId}.mp4`
    : `${videoId} ${rangeLabel(range.fromSec, range.toSec)}.mp4`;
}

/** The job key: the same video and part is the same download. */
export function downloadKey(videoId: string, range?: SourceRange): string {
  const part = range === undefined ? 'all' : rangeLabel(range.fromSec, range.toSec);
  return `download:${videoId}:${part}`;
}

/** Free space to ask for: the estimate plus half again and 1 GiB for merging; 3 GiB when unknown. */
export function diskNeeded(estimatedBytes?: number): number {
  return estimatedBytes === undefined ? 3 * GIB : Math.ceil(estimatedBytes * 1.5) + GIB;
}

/** The credit to give when a video is under Creative Commons Attribution; else undefined. */
export function creditLine(info: VideoInfo): string | undefined {
  if (info.licence === undefined || !info.licence.includes('Creative Commons')) return undefined;
  return `credit: ${info.title} by ${info.channel}, ${watchUrl(info.videoId)} (CC BY)`;
}

/** The warning for a video taken without ffmpeg (shared by the check and the finished job). */
export function lowQualityIssue(): PlanIssue {
  return {
    severity: 'warning',
    code: 'LINK_LOW_QUALITY',
    path: '',
    message: 'Without ffmpeg the video downloads at a lower quality.',
    hint: 'Install ffmpeg (macOS: brew install ffmpeg) for 1080p.',
  };
}

/** How long the saved file should be: the part when there is one, else the whole video. */
export function expectedLengthMs(durationSec: number, range?: SourceRange): number {
  return Math.round((range === undefined ? durationSec : range.toSec - range.fromSec) * 1000);
}

/** A part needs ffmpeg to cut it (yt-dlp's --download-sections). */
export function rangeNeedsFfmpeg(): EngineError {
  return engineError(
    'LINK_RANGE_NEEDS_FFMPEG',
    'Downloading only part of a video needs ffmpeg.',
    'Install ffmpeg (macOS: brew install ffmpeg), or download the whole video.',
  );
}
