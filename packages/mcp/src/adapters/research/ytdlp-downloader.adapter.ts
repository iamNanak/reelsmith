import { join } from 'node:path';
import type { ProcessRunner } from '@reelsmith/platform';
import { engineError, err, ok, type EngineError } from '@reelsmith/schema';
import type { DownloadItem } from '../../domain/broll-research.js';
import type { SectionDownloader } from '../../ports/broll-research.port.js';

export interface YtDlpOptions {
  readonly runner: ProcessRunner;
  readonly findBinary: (name: string) => Promise<string | undefined>;
}

/** yt-dlp's builds carry GPL parts, so Reelsmith never ships it: the user's own copy runs. */
function missing(): EngineError {
  return engineError(
    'BROLL_DOWNLOADER_MISSING',
    'yt-dlp is not installed, and Reelsmith does not ship it (its builds include GPL parts).',
    'Ask the user to install it themselves (macOS: brew install yt-dlp; others: https://github.com/yt-dlp/yt-dlp#installation), or to save the clips into their B-roll folder and log them as platform "file".',
  );
}

function formatFor(item: DownloadItem): string {
  const h = String(item.height);
  return item.kind === 'proxy'
    ? `bv*[height<=${h}]/b[height<=${h}]/wv*/w`
    : `bv*[height<=${h}]/b[height<=${h}]`;
}

/** yt-dlp arguments for one item: video only, only the section's seconds. */
export function ytDlpArgs(item: DownloadItem, folder: string): string[] {
  const section =
    item.kind === 'section' && item.fromSec !== undefined && item.toSec !== undefined
      ? [
          '--download-sections',
          `*${item.fromSec.toFixed(2)}-${item.toSec.toFixed(2)}`,
          '--force-keyframes-at-cuts',
        ]
      : [];
  return [
    '--no-playlist',
    '--no-progress',
    '-f',
    formatFor(item),
    ...section,
    '-o',
    join(folder, `${item.fileName}.%(ext)s`),
    '--no-simulate',
    '--print',
    'after_move:filepath',
    item.source,
  ];
}

/** Downloads with the yt-dlp on the user's PATH, as an external program. */
export function createYtDlpDownloader(options: YtDlpOptions): SectionDownloader {
  return {
    available: async () => {
      const program = await options.findBinary('yt-dlp');
      if (program === undefined) return err(missing());
      const run = await options.runner.run({ file: program, args: ['--version'] });
      if (!run.ok) return err(missing());
      return ok({ program, version: new TextDecoder().decode(run.value.stdout).trim() });
    },
    command: (item, folder) => ['yt-dlp', ...ytDlpArgs(item, folder)],
    download: async (item, at) => {
      const program = await options.findBinary('yt-dlp');
      if (program === undefined) return err(missing());
      const args = ytDlpArgs(item, at.folder);
      const run = await options.runner.run(
        { file: program, args },
        at.signal === undefined ? {} : { signal: at.signal },
      );
      if (!run.ok) {
        const code = run.error.kind === 'aborted' ? 'ABORTED' : 'BROLL_DOWNLOAD_FAILED';
        return err(
          engineError(
            code,
            `yt-dlp could not get ${item.source}.`,
            run.error.stderrTail.slice(-400),
          ),
        );
      }
      const path = new TextDecoder().decode(run.value.stdout).trim().split('\n').at(-1) ?? '';
      return path === ''
        ? err(engineError('BROLL_DOWNLOAD_FAILED', `yt-dlp wrote no file for ${item.source}.`))
        : ok(path);
    },
  };
}
