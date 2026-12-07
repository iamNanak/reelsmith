import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';

/**
 * Turns a path as a person or agent typed it into an absolute path, without touching the disk.
 * Handles what people actually paste: surrounding quotes, `file://` URLs from a drag and drop,
 * shell-escaped spaces (`My\ Movie.mov`) and `~`. Relative paths are rejected, because the
 * server's working directory is whatever the host app chose, not the user's.
 * Windows paths (`C:\…`, `C:/…`, `\\server\share\…`) are absolute too, on any OS: which kind a
 * path is comes from its shape, so this stays pure and testable on a Mac.
 */
export function resolveUserPath(raw: string, homeDir: string): Result<string, EngineError> {
  const text = cleanUp(raw);
  if (text === '') {
    return err(engineError('PATH_EMPTY', 'The path is empty.', 'Pass the full path to the file.'));
  }
  const expanded = expandHome(text, homeDir);
  if (!isAbsolutePath(expanded)) {
    const example = joinPath(homeDir, 'Desktop', 'take1.mov');
    return err(
      engineError(
        'PATH_RELATIVE',
        `"${raw.trim()}" is a relative path, and this server cannot know which folder it is relative to.`,
        `Use the full path, for example ${example} or ~/Desktop/take1.mov.`,
      ),
    );
  }
  return ok(normalizePath(expanded));
}

/** Quotes, file:// URLs and (on POSIX-looking paths only) shell escapes. */
function cleanUp(raw: string): string {
  const text = fromFileUrl(stripQuotes(raw.trim()));
  // In a Windows path a backslash separates folders; it never escapes anything.
  const windows = windowsRoot(text) !== undefined || text.startsWith('~\\');
  return windows ? text : unescapeShell(text);
}

/** `C:\…`, `C:/…`, `\\server\share\…` (Windows) or `/…` (POSIX). */
export function isAbsolutePath(path: string): boolean {
  return path.startsWith('/') || windowsRoot(path) !== undefined;
}

/** `C:\` for a drive path, `\\server\share\` for a UNC path, else undefined (POSIX). */
function windowsRoot(path: string): string | undefined {
  if (/^[A-Za-z]:[\\/]/.test(path)) {
    return `${path.slice(0, 2)}\\`;
  }
  const unc = /^\\\\[^\\/]+[\\/][^\\/]+/.exec(path);
  return unc === null ? undefined : `${unc[0].replace(/\//g, '\\')}\\`;
}

/** Joins names under an absolute path, with that path's own separator. */
export function joinPath(base: string, ...names: readonly string[]): string {
  const sep = windowsRoot(base) === undefined ? '/' : '\\';
  return normalizePath([base, ...names].join(sep));
}

function stripQuotes(text: string): string {
  const first = text.at(0);
  const last = text.at(-1);
  const quoted = text.length >= 2 && first === last && (first === '"' || first === "'");
  return quoted ? text.slice(1, -1).trim() : text;
}

function fromFileUrl(text: string): string {
  if (!text.toLowerCase().startsWith('file://')) {
    return text;
  }
  const rest = text.slice('file://'.length);
  const withoutHost = rest.startsWith('localhost/') ? rest.slice('localhost'.length) : rest;
  return dropSlashBeforeDrive(decodeOrKeep(withoutHost));
}

function decodeOrKeep(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** `file:///C:/Users/…` leaves `/C:/Users/…`; the drive letter starts the path. */
function dropSlashBeforeDrive(text: string): string {
  return /^\/[A-Za-z]:[\\/]/.test(text) ? text.slice(1) : text;
}

/** Terminal drag and drop escapes spaces and brackets with a backslash. */
function unescapeShell(text: string): string {
  return text.replace(/\\([ ()&'[\]])/g, '$1');
}

function expandHome(text: string, homeDir: string): string {
  if (text === '~') {
    return homeDir;
  }
  return /^~[\\/]/.test(text) ? joinPath(homeDir, text.slice(2)) : text;
}

/**
 * Collapses repeated separators, `.` and `..` in an absolute path. POSIX paths keep `/`;
 * Windows paths (drive or UNC) come back with `\`, as path.win32.normalize writes them.
 */
export function normalizePath(path: string): string {
  const root = windowsRoot(path);
  if (root === undefined) {
    return `/${collapse(path.split('/')).join('/')}`;
  }
  return root + collapse(path.slice(root.length).split(/[\\/]/)).join('\\');
}

function collapse(parts: readonly string[]): string[] {
  const kept: string[] = [];
  for (const part of parts) {
    if (part === '..') {
      kept.pop();
    } else if (part !== '' && part !== '.') {
      kept.push(part);
    }
  }
  return kept;
}

/**
 * True when `path` is `root` or inside it (both absolute and normalised). Windows paths
 * compare without case, as the file system does.
 */
export function isInside(path: string, root: string): boolean {
  const windows = windowsRoot(root) !== undefined;
  const fold = (p: string): string => (windows ? p.replace(/\//g, '\\').toLowerCase() : p);
  const sep = windows ? '\\' : '/';
  const trimmed = fold(root).replace(windows ? /\\+$/ : /\/+$/, '');
  const target = fold(path);
  return target === trimmed || target.startsWith(`${trimmed}${sep}`);
}
