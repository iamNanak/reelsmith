import type { PlanIssue } from '@reelsmith/schema';
import type { VideoInfo } from './video-probe.js';
import { rangeLabel, type SourceRange } from './time-range.js';

/**
 * The longest video (or part) Reelsmith takes: 3 hours. Mirrors analyze's MAX_SOURCE_MS, which
 * analyze does not export.
 */
export const MAX_SOURCE_SEC = 3 * 60 * 60;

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
  return `credit: ${info.title} by ${info.channel}, https://www.youtube.com/watch?v=${info.videoId} (CC BY)`;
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
