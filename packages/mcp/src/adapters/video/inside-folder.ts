import nodePath from 'node:path';

type PathModule = Pick<typeof nodePath, 'isAbsolute' | 'relative' | 'resolve'>;

/**
 * True when `printed` is an absolute path strictly inside `folder`. Compared with
 * path.relative, so `/w/dl2/x` is not inside `/w/dl`, and Windows separators and drive-letter
 * case are handled by the path module in use (win32 in tests, the real one at run time).
 */
export function isInsideFolder(
  printed: string,
  folder: string,
  path: PathModule = nodePath,
): boolean {
  if (!path.isAbsolute(printed)) return false;
  const rel = path.relative(path.resolve(folder), path.resolve(printed));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}
