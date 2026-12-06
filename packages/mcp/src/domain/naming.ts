/** "/x/My Take.final.mov" → "My Take.final.mp4". */
export function reelFileName(clipPath: string): string {
  const base = clipPath.split('/').at(-1) ?? 'reel';
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  return `${stem === '' ? 'reel' : stem}.mp4`;
}

/** "take1.mp4" → "take1 (2).mp4" when taken, then "(3)"…; never overwrites a finished reel. */
export function nextFreeName(base: string, existing: ReadonlySet<string>): string {
  if (!existing.has(base)) {
    return base;
  }
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const ext = dot > 0 ? base.slice(dot) : '';
  for (let n = 2; ; n++) {
    const candidate = `${stem} (${String(n)})${ext}`;
    if (!existing.has(candidate)) {
      return candidate;
    }
  }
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
