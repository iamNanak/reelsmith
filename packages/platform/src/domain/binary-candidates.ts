/**
 * Folders checked after PATH. Apps started from the macOS Dock or Finder (Claude Desktop, for
 * example) get a minimal PATH that leaves out Homebrew, where ffmpeg usually lives.
 */
const FALLBACK_DIRS = ['/opt/homebrew/bin', '/usr/local/bin'];

function trimSlash(dir: string): string {
  return dir.length > 1 && dir.endsWith('/') ? dir.slice(0, -1) : dir;
}

/**
 * Full paths to try, in order, when looking for the program `name`. Only absolute folders are
 * used: a relative PATH entry would depend on the current directory. A name containing a slash
 * is a path, not a program name: an absolute one is returned as is, a relative one never matches.
 */
export function binaryCandidates(name: string, pathVar: string | undefined): string[] {
  if (name === '') return [];
  if (name.includes('/')) return name.startsWith('/') ? [name] : [];
  const pathDirs = (pathVar ?? '').split(':').filter((dir) => dir.startsWith('/'));
  const dirs = new Set([...pathDirs, ...FALLBACK_DIRS].map(trimSlash));
  return [...dirs].map((dir) => `${dir === '/' ? '' : dir}/${name}`);
}
