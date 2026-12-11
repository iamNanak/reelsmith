// Pure helpers for asset installs: keys, sizes, labels and error text.
import type { AssetsInfo } from './api.js';

export interface InstallSelection {
  readonly ids?: readonly string[];
  readonly kind?: string;
  readonly all?: boolean;
}

/** One install that follows a background job. */
export interface InstallRun {
  readonly key: string;
  readonly selection: InstallSelection;
  readonly jobId: string;
  readonly percent: number;
  readonly stage: string;
  readonly error?: string | undefined;
}

/** The same selection always gets the same key, so a second click finds the running install. */
export function installKey(sel: InstallSelection): string {
  if (sel.ids !== undefined && sel.ids.length > 0) return [...sel.ids].sort().join(',');
  return `${sel.kind ?? 'all'}:all`;
}

export function formatMb(bytes: number): string {
  const mb = bytes / 1_000_000;
  return mb < 100 ? `${mb.toFixed(1)} MB` : `${String(Math.round(mb))} MB`;
}

export function trackLabel(t: { title: string; installed: boolean; sizeBytes: number }): string {
  return t.installed ? t.title : `${t.title} (not installed, ${formatMb(t.sizeBytes)})`;
}

/** Bytes still to download for music that is not installed yet. */
export function musicDownloadBytes(assets: Pick<AssetsInfo, 'downloads'>): number {
  return assets.downloads
    .filter((d) => d.kind === 'music' && d.state !== 'installed')
    .reduce((sum, d) => sum + d.downloadBytes, 0);
}

const ERROR_TEXT: Readonly<Record<string, string>> = {
  ASSET_DOWNLOAD_FAILED: "Couldn't download — check your connection, then Retry (it resumes)",
  ASSET_CHECKSUM: 'Download was corrupted — Retry',
  ABORTED: 'Download cancelled',
};

export function installErrorText(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const { code, message } = error as { code?: unknown; message?: unknown };
    if (typeof code === 'string' && ERROR_TEXT[code] !== undefined) return ERROR_TEXT[code];
    if (typeof message === 'string' && message !== '') return message;
  }
  if (typeof error === 'string' && error !== '') return error;
  return 'Download failed — Retry';
}
