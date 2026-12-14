import { join } from 'node:path';
import type { VideoDownloadRequest } from '../../ports/video-fetcher.port.js';

/** The helper programs found next to yt-dlp. Both are optional. */
export interface HelperPaths {
  readonly ffmpeg?: string;
  readonly deno?: string;
}

const PROGRESS_TEMPLATE =
  'download:RSP %(progress.status)s %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s %(info.format_id)s';

/**
 * No cookies or sign-in flags, ever: Reelsmith never reads a browser's cookie store. UTF-8
 * output, because on Windows yt-dlp otherwise prints in the system code page and a home such as
 * C:\Users\Zoë comes back garbled.
 */
function baseArgs(helpers: HelperPaths): string[] {
  return [
    '--ignore-config',
    '--no-playlist',
    '--no-warnings',
    '--encoding',
    'utf-8',
    ...(helpers.deno === undefined ? [] : ['--js-runtimes', `deno:${helpers.deno}`]),
  ];
}

/** Best 1080 H.264 video plus the original-language audio; one file with sound without ffmpeg. */
function formatArgs(helpers: HelperPaths): string[] {
  if (helpers.ffmpeg === undefined) return ['-f', 'b', '-S', 'res:1080'];
  return [
    '-f',
    'bv*+ba[format_note*=original]/bv*+ba/b',
    '-S',
    'res:1080,vcodec:h264,acodec:m4a',
    '--merge-output-format',
    'mp4',
    '--ffmpeg-location',
    helpers.ffmpeg,
  ];
}

/** `yt-dlp -J`: the same format choice as the download, so requested_formats sizes match. */
export function probeArgs(url: string, helpers: HelperPaths): string[] {
  return [...baseArgs(helpers), ...formatArgs(helpers), '-J', '--', url];
}

function sectionArgs(range: VideoDownloadRequest['range']): string[] {
  if (range === undefined) return [];
  return [
    '--download-sections',
    `*${String(range.fromSec)}-${String(range.toSec)}`,
    '--force-keyframes-at-cuts',
  ];
}

/** `-o` is a template: a `%` in the folder (a user's folder name) must be doubled. */
function outputTemplate(req: VideoDownloadRequest): string {
  return join(req.folder.replaceAll('%', '%%'), `${req.videoId}.%(ext)s`);
}

/** The download command. The URL is last, after `--`, so it can never act as an option. */
export function downloadArgs(req: VideoDownloadRequest, helpers: HelperPaths): string[] {
  return [
    ...baseArgs(helpers),
    ...formatArgs(helpers),
    '--restrict-filenames',
    ...sectionArgs(req.range),
    '--max-filesize',
    '8G',
    '--newline',
    '--progress',
    '--progress-template',
    PROGRESS_TEMPLATE,
    '-o',
    outputTemplate(req),
    '--print',
    'after_move:filepath',
    '--',
    req.url,
  ];
}
