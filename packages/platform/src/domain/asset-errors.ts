import { closestKey, engineError, type EngineError } from '@reelsmith/schema';
import { downloadBytes, formatBytes, type AssetEntry } from './asset-manifest.js';

/**
 * The asset store's expected failures, each with a hint an agent can act on. Codes:
 * ASSET_UNKNOWN, ASSET_NOT_INSTALLED, ASSET_DOWNLOAD_FAILED, ASSET_CHECKSUM, ABORTED.
 */

/** The exact MCP call that installs these assets, e.g. `install_assets {"ids":["font:anton"]}`. */
export function installCall(ids: readonly string[]): string {
  return `install_assets ${JSON.stringify({ ids: [...ids] })}`;
}

/** Total download size of the entries, e.g. "1.2 MB". */
export function downloadSize(entries: readonly AssetEntry[]): string {
  return formatBytes(entries.reduce((sum, entry) => sum + downloadBytes(entry), 0));
}

export function notInstalled(entries: readonly AssetEntry[]): EngineError {
  const ids = entries.map((entry) => entry.id);
  const names = entries.map((entry) => `${entry.id} (${entry.licence})`).join(', ');
  return engineError(
    'ASSET_NOT_INSTALLED',
    `Not installed yet: ${names}; ${downloadSize(entries)} to download.`,
    `Tell the user the size, then call ${installCall(ids)} and try again.`,
  );
}

export function unknownAsset(id: string, known: readonly string[]): EngineError {
  const guess = closestKey(id, known);
  return engineError(
    'ASSET_UNKNOWN',
    `There is no asset "${id}".`,
    guess === undefined
      ? 'Call list_assets to see every font and model id.'
      : `Did you mean \`${guess}\`?`,
  );
}

export function downloadFailed(entry: AssetEntry, reason: string): EngineError {
  return engineError(
    'ASSET_DOWNLOAD_FAILED',
    `Could not download ${entry.id}: ${reason}.`,
    'Check the internet connection (set HTTPS_PROXY if you are behind a proxy) and call it again; a partial download resumes where it stopped.',
  );
}

export function checksumFailed(entry: AssetEntry, path: string): EngineError {
  return engineError(
    'ASSET_CHECKSUM',
    `${entry.id}: ${path} did not match its pinned sha256, so it was deleted.`,
    'Try again; if it keeps failing the upstream file changed, so report it to Reelsmith.',
  );
}

export const ASSET_ABORTED: EngineError = engineError(
  'ABORTED',
  'The download was cancelled; the partial file is kept so the next try resumes.',
);
