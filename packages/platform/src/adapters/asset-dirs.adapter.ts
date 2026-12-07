import { homedir } from 'node:os';
import { posix, win32 } from 'node:path';

type Env = Readonly<Record<string, string | undefined>>;

export interface AssetDirOptions {
  readonly env?: Env;
  readonly home?: string;
  readonly platform?: NodeJS.Platform;
}

function set(value: string | undefined): string | undefined {
  return value === undefined || value.trim() === '' ? undefined : value;
}

/** The per-user data folder Reelsmith keeps on each OS (assets go in its `assets/`). */
function appDataDir(platform: NodeJS.Platform, env: Env, home: string): string {
  if (platform === 'win32') {
    const local = set(env['LOCALAPPDATA']) ?? win32.join(home, 'AppData', 'Local');
    return win32.join(local, 'Reelsmith');
  }
  if (platform === 'darwin') return posix.join(home, 'Library', 'Application Support', 'Reelsmith');
  const data = set(env['XDG_DATA_HOME']) ?? posix.join(home, '.local', 'share');
  return posix.join(data, 'reelsmith');
}

/**
 * Where downloaded assets live: REELSMITH_ASSETS_DIR, else macOS
 * `~/Library/Application Support/Reelsmith/assets`, Windows `%LOCALAPPDATA%\Reelsmith\assets`,
 * Linux `$XDG_DATA_HOME/reelsmith/assets` (`~/.local/share` when unset).
 */
export function defaultAssetsDir(options: AssetDirOptions = {}): string {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const fromEnv = set(env['REELSMITH_ASSETS_DIR']);
  if (fromEnv !== undefined) return fromEnv;
  const path = platform === 'win32' ? win32 : posix;
  return path.join(appDataDir(platform, env, options.home ?? homedir()), 'assets');
}

/** Models: REELSMITH_MODELS_DIR (as before), else `<assets>/models`. */
export function defaultModelsDir(options: AssetDirOptions = {}): string {
  const env = options.env ?? process.env;
  const fromEnv = set(env['REELSMITH_MODELS_DIR']);
  if (fromEnv !== undefined) return fromEnv;
  const path = (options.platform ?? process.platform) === 'win32' ? win32 : posix;
  return path.join(defaultAssetsDir(options), 'models');
}
