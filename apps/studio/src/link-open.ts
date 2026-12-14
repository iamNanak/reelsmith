// A link download on the start screen: the download shows in the analyze progress bar, then the
// file opens like a local clip. Only a download that still owns the screen opens its file.
import { hasSavedLink, resumeLink, startLink, type LinkIo, type LinkRequest } from './link-jobs.js';
import type { StudioState, Store } from './store.js';

/** The busy text while a link downloads; with phase 'analyzing' it marks the download's screen. */
export const LINK_BUSY = 'Downloading';

/** True while a link download shows its progress (the form is disabled and Cancel shows). */
export function downloading(state: StudioState): boolean {
  return state.phase === 'analyzing' && state.busy === LINK_BUSY;
}

/** The box's fields as typed. */
interface LinkValues {
  readonly url: string;
  readonly from: string;
  readonly to: string;
}

/** What to ask the engine for; undefined for a blank link. Blank From/To are left out. */
export function linkRequest(values: LinkValues): LinkRequest | undefined {
  const url = values.url.trim();
  if (url === '') return undefined;
  const from = values.from.trim();
  const to = values.to.trim();
  return { url, ...(from === '' ? {} : { from }), ...(to === '' ? {} : { to }) };
}

type Open = (path: string) => unknown;

function show(store: Store): void {
  store.set({ phase: 'analyzing', busy: LINK_BUSY, analyzeJob: undefined });
}

/** Opens the file, or returns to the start screen; nothing when another open took over. */
async function finish(store: Store, path: string | undefined, open: Open): Promise<void> {
  if (!downloading(store.get())) return;
  if (path === undefined) store.set({ phase: 'empty', busy: undefined });
  else await open(path);
}

/** Downloads the link (or reuses the file) and opens it; failures go back to the start screen. */
export async function openLink(
  store: Store,
  at: { req: LinkRequest; open: Open },
  io?: LinkIo,
): Promise<void> {
  if (downloading(store.get())) return;
  show(store);
  await finish(store, await startLink(store, at.req, io), at.open);
}

/** On load: a saved download takes the start screen only while nothing else is open. */
export async function resumeOpenLink(store: Store, open: Open, io?: LinkIo): Promise<void> {
  if (store.get().phase !== 'empty' || !hasSavedLink(io)) return;
  show(store);
  let path: string | undefined;
  await resumeLink(
    store,
    (p) => {
      path = p;
    },
    io,
  );
  await finish(store, path, open);
}
