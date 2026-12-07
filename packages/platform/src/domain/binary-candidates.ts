/** How the host OS writes paths and the PATH variable. */
export type PathStyle = 'posix' | 'win32';

/**
 * Folders checked after PATH. Apps started from the macOS Dock or Finder (Claude Desktop, for
 * example) get a minimal PATH that leaves out Homebrew, where ffmpeg usually lives.
 */
const FALLBACK_DIRS = ['/opt/homebrew/bin', '/usr/local/bin'];

/** `C:\…`, `C:/…` or a `\\server\share` UNC path. */
const WIN_ABSOLUTE = /^(?:[A-Za-z]:[\\/]|\\\\)/;
/** A file name that already has an extension, such as `ffmpeg.exe`. */
const HAS_EXTENSION = /\.[^.\\/]+$/;

function trimSlash(dir: string, style: PathStyle): string {
  const trailing = style === 'win32' ? /[\\/]$/ : /\/$/;
  const root = style === 'win32' ? /^[A-Za-z]:[\\/]$/ : /^\/$/;
  return root.test(dir) || !trailing.test(dir) ? dir : dir.slice(0, -1);
}

function posixCandidates(name: string, pathVar: string | undefined): string[] {
  if (name.includes('/')) return name.startsWith('/') ? [name] : [];
  const pathDirs = (pathVar ?? '').split(':').filter((dir) => dir.startsWith('/'));
  const dirs = new Set([...pathDirs, ...FALLBACK_DIRS].map((dir) => trimSlash(dir, 'posix')));
  return [...dirs].map((dir) => `${dir === '/' ? '' : dir}/${name}`);
}

/**
 * Windows: PATH is `;`-separated and programs are `.exe` files. Only `.exe` is tried for a bare
 * name because the runner starts programs without a shell, which cannot run `.cmd` or `.bat`.
 */
function win32Candidates(name: string, pathVar: string | undefined): string[] {
  if (/[\\/]/.test(name)) return WIN_ABSOLUTE.test(name) ? [name] : [];
  const file = HAS_EXTENSION.test(name) ? name : `${name}.exe`;
  const pathDirs = (pathVar ?? '')
    .split(';')
    .map((dir) => dir.trim().replace(/^"(.*)"$/, '$1'))
    .filter((dir) => WIN_ABSOLUTE.test(dir));
  const dirs = new Set(pathDirs.map((dir) => trimSlash(dir, 'win32')));
  return [...dirs].map((dir) => (/[\\/]$/.test(dir) ? `${dir}${file}` : `${dir}\\${file}`));
}

/**
 * Full paths to try, in order, when looking for the program `name`. Only absolute folders are
 * used: a relative PATH entry would depend on the current directory. A name containing a path
 * separator is a path, not a program name: an absolute one is returned as is, a relative one
 * never matches.
 */
export function binaryCandidates(
  name: string,
  pathVar: string | undefined,
  style: PathStyle = 'posix',
): string[] {
  if (name === '') return [];
  return style === 'win32' ? win32Candidates(name, pathVar) : posixCandidates(name, pathVar);
}
