// Which research the user last started on each clip, kept in the browser between visits.
const KEY_PREFIX = 'reelsmith.research.';

/** The research the user last started on this clip (several may exist for one clip). */
export function rememberedId(analysisId: string): string | undefined {
  try {
    return globalThis.localStorage.getItem(KEY_PREFIX + analysisId) ?? undefined;
  } catch {
    return undefined;
  }
}

export function rememberId(analysisId: string, researchId: unknown): void {
  if (typeof researchId !== 'string') return;
  try {
    globalThis.localStorage.setItem(KEY_PREFIX + analysisId, researchId);
  } catch {
    // Storage off (private mode): the clip's newest record is used instead.
  }
}
