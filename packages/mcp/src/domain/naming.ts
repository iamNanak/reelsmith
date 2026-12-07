import type { Canvas } from '@reelsmith/schema';

/** "/x/My Take.final.mov" (or "C:\\x\\My Take.final.mov") → "My Take.final.mp4". */
export function reelFileName(clipPath: string): string {
  const base = clipPath.split(/[\\/]/).at(-1) ?? 'reel';
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  return `${stem === '' ? 'reel' : stem}.mp4`;
}

/**
 * One file name per canvas: 9:16 keeps the plain name ("take1.mp4", as in Phase 1), every
 * other canvas adds its shape ("take1 16x9.mp4").
 */
export function reelFileNames(clipPath: string, canvases: readonly Canvas[]): string[] {
  const name = reelFileName(clipPath);
  const stem = name.slice(0, -'.mp4'.length);
  return canvases.map((canvas) =>
    canvas === '9:16' ? name : `${stem} ${canvas.replace(':', 'x')}.mp4`,
  );
}

/** "take1.mp4", 3 → "take1 (3).mp4"; copy 1 is the name itself. */
export function withCopyNumber(fileName: string, copy: number): string {
  if (copy <= 1) {
    return fileName;
  }
  const dot = fileName.lastIndexOf('.');
  const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
  const ext = dot > 0 ? fileName.slice(dot) : '';
  return `${stem} (${String(copy)})${ext}`;
}

/** Plan ids are "pl-" plus the first 16 hex characters of the plan's content hash. */
export function planIdFromHash(hash: string): string {
  return `pl-${hash.slice(0, 16)}`;
}

/** At most one progress notification per second; the final 100 % always goes out. */
export function shouldSendProgress(
  last: { readonly atMs: number; readonly percent: number } | undefined,
  next: { readonly atMs: number; readonly percent: number },
): boolean {
  if (last === undefined || next.percent >= 100) {
    return last?.percent !== next.percent;
  }
  return next.atMs - last.atMs >= 1_000 && next.percent !== last.percent;
}
