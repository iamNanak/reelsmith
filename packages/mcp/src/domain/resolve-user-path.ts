import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';

/**
 * Turns a path as a person or agent typed it into an absolute path, without touching the disk.
 * Handles what people actually paste: surrounding quotes, `file://` URLs from a drag and drop,
 * shell-escaped spaces (`My\ Movie.mov`) and `~`. Relative paths are rejected, because the
 * server's working directory is whatever the host app chose, not the user's.
 */
export function resolveUserPath(raw: string, homeDir: string): Result<string, EngineError> {
  const text = unescapeShell(fromFileUrl(stripQuotes(raw.trim())));
  if (text === '') {
    return err(engineError('PATH_EMPTY', 'The path is empty.', 'Pass the full path to the file.'));
  }
  const expanded = expandHome(text, homeDir);
  if (!expanded.startsWith('/')) {
    return err(
      engineError(
        'PATH_RELATIVE',
        `"${raw.trim()}" is a relative path, and this server cannot know which folder it is relative to.`,
        'Use the full path, for example /Users/me/Desktop/take1.mov or ~/Desktop/take1.mov.',
      ),
    );
  }
  return ok(normalizePath(expanded));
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
  try {
    return decodeURIComponent(withoutHost);
  } catch {
    return withoutHost;
  }
}

/** Terminal drag and drop escapes spaces and brackets with a backslash. */
function unescapeShell(text: string): string {
  return text.replace(/\\([ ()&'[\]])/g, '$1');
}

function expandHome(text: string, homeDir: string): string {
  if (text === '~') {
    return homeDir;
  }
  return text.startsWith('~/') ? `${homeDir.replace(/\/+$/, '')}/${text.slice(2)}` : text;
}

/** Collapses `//`, `.` and `..` in an absolute POSIX path. */
export function normalizePath(path: string): string {
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (part === '..') {
      parts.pop();
    } else if (part !== '' && part !== '.') {
      parts.push(part);
    }
  }
  return `/${parts.join('/')}`;
}

/** True when `path` is `root` or inside it (both absolute and normalised). */
export function isInside(path: string, root: string): boolean {
  const trimmed = root.replace(/\/+$/, '');
  return path === trimmed || path.startsWith(`${trimmed}/`);
}
