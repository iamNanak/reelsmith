const NUMBERED = /^(.*) \((\d+)\)$/;

interface NameParts {
  readonly stem: string;
  readonly ext: string;
  readonly start: number;
}

function splitName(base: string): NameParts {
  const dot = base.lastIndexOf('.');
  const hasExt = dot > 0;
  const name = hasExt ? base.slice(0, dot) : base;
  const ext = hasExt ? base.slice(dot) : '';
  const match = NUMBERED.exec(name);
  if (match?.[1] !== undefined && match[2] !== undefined) {
    return { stem: match[1], ext, start: Number(match[2]) + 1 };
  }
  return { stem: name, ext, start: 2 };
}

/**
 * Picks a file name that is not in `existing`, the way Finder does: "take1.mp4" becomes
 * "take1 (2).mp4", then "take1 (3).mp4". A base that already ends in " (n)" continues from n+1.
 */
export function nextFreeName(base: string, existing: ReadonlySet<string>): string {
  if (!existing.has(base)) return base;
  const { stem, ext, start } = splitName(base);
  for (let n = start; ; n += 1) {
    const candidate = `${stem} (${String(n)})${ext}`;
    if (!existing.has(candidate)) return candidate;
  }
}
