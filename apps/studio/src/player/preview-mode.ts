// Which picture the preview plays, remembered across reloads. Draft plays fast low-res windows
// of the current edit; Final the latest render; Raw the clip. The switch itself is in
// preview-mode-switch.ts (DOM; kept apart so this module loads in Node tests).
import type { PreviewMode, Store } from '../store.js';

export const PREVIEW_MODE_KEY = 'reelsmith.previewMode';

export const PREVIEW_MODES: readonly { value: PreviewMode; label: string; hint: string }[] = [
  { value: 'draft', label: 'Draft', hint: 'A quick preview of your latest edits' },
  { value: 'final', label: 'Final', hint: 'The latest full render' },
  { value: 'raw', label: 'Raw', hint: 'The clip as it was filmed' },
];

const isMode = (value: unknown): value is PreviewMode =>
  PREVIEW_MODES.some((m) => m.value === value);

/** localStorage, or undefined where it is missing or blocked (Node, some private windows). */
function browserStorage(): Storage | undefined {
  try {
    return (globalThis as { localStorage?: Storage }).localStorage;
  } catch {
    return undefined;
  }
}

export function loadPreviewMode(
  storage: Pick<Storage, 'getItem'> | undefined = browserStorage(),
): PreviewMode {
  try {
    const saved = storage?.getItem(PREVIEW_MODE_KEY);
    return isMode(saved) ? saved : 'draft';
  } catch {
    return 'draft';
  }
}

export function savePreviewMode(
  mode: PreviewMode,
  storage: Pick<Storage, 'setItem'> | undefined = browserStorage(),
): void {
  try {
    storage?.setItem(PREVIEW_MODE_KEY, mode);
  } catch {
    // A full or blocked storage only loses the remembered choice.
  }
}

/** Sets and remembers the mode. */
export function choosePreviewMode(store: Store, mode: PreviewMode): void {
  savePreviewMode(mode);
  store.set({ previewMode: mode });
}
