// Reopens the clip that was open before a reload. Plans and their history are saved on disk by
// the engine, so the analysis id alone is enough to resume where the user left off.
import { follow, type StudioState, type Store } from './store.js';

export const LAST_CLIP_KEY = 'reelsmith.lastAnalysisId';

type ClipStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** localStorage, or undefined where it is missing or blocked (Node, some private windows). */
function browserStorage(): ClipStorage | undefined {
  try {
    return (globalThis as { localStorage?: Storage }).localStorage;
  } catch {
    return undefined;
  }
}

export function loadLastClip(
  storage: Pick<Storage, 'getItem'> | undefined = browserStorage(),
): string | undefined {
  try {
    const saved = storage?.getItem(LAST_CLIP_KEY);
    return saved === null || saved === undefined || saved === '' ? undefined : saved;
  } catch {
    return undefined;
  }
}

export function rememberLastClip(
  analysisId: string,
  storage: Pick<Storage, 'setItem'> | undefined = browserStorage(),
): void {
  try {
    storage?.setItem(LAST_CLIP_KEY, analysisId);
  } catch {
    // A full or blocked storage only loses the resume on reload.
  }
}

export function forgetLastClip(
  storage: Pick<Storage, 'removeItem'> | undefined = browserStorage(),
): void {
  try {
    storage?.removeItem(LAST_CLIP_KEY);
  } catch {
    // Nothing to do: the next load just tries the old id and forgets it then.
  }
}

/** True once a clip is open: in the editor, or a long source waiting on Pick a moment. */
export function openedPhase(phase: StudioState['phase']): boolean {
  return phase === 'ready' || phase === 'picking';
}

/** Remembers each clip once it is open, so opening another clip replaces the saved one. */
export function rememberOpenClip(
  store: Store,
  storage: Pick<Storage, 'setItem'> | undefined = browserStorage(),
): () => void {
  return follow(
    store,
    (s) => [s.phase, s.analysis],
    () => {
      const { phase, analysis } = store.get();
      if (openedPhase(phase) && analysis !== undefined) rememberLastClip(analysis.id, storage);
    },
  );
}

export interface ResumeIo {
  /** Defaults to localStorage. */
  readonly storage?: ClipStorage;
  /** Whether the engine still has this analysis (false or a throw both mean no). */
  readonly exists: (analysisId: string) => Promise<boolean>;
  /** Opens the analysis like a fresh open does; true when the editor ended up ready. */
  readonly open: (analysisId: string) => Promise<boolean>;
}

/** Reopens the remembered clip; an id that is gone or fails to open is forgotten quietly. */
export async function resumeLastClip(io: ResumeIo): Promise<void> {
  const analysisId = loadLastClip(io.storage);
  if (analysisId === undefined) return;
  const known = await io.exists(analysisId).catch(() => false);
  if (known && (await io.open(analysisId))) return;
  forgetLastClip(io.storage);
}
