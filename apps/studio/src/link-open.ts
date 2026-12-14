// A link download on the start screen: the download shows in the analyze progress bar, then the
// file opens like a local clip. Only a download that still owns the screen opens its file.
import {
  hasSavedLink,
  resumeLink,
  startLink,
  type LinkIo,
  type LinkRequest,
  type LinkResult,
} from './link-jobs.js';
import type { StudioState, Store } from './store.js';

/** The busy text while a link downloads; with phase 'analyzing' it marks the download's screen. */
export const LINK_BUSY = 'Downloading';

/** True while a link download shows its progress (the form is disabled and Cancel shows). */
export function downloading(state: StudioState): boolean {
  return state.phase === 'analyzing' && state.busy === LINK_BUSY;
}

/** Which parts of the progress area show. `saved`: a link job is saved (hasSavedLink). */
export function linkControls(
  state: StudioState,
  saved: boolean,
): { bar: boolean; cancel: boolean; reconnect: boolean } {
  if (downloading(state)) return { bar: true, cancel: true, reconnect: false };
  // A lost stream left a saved job and nothing following it: offer a way back in or out.
  if (state.phase === 'empty' && saved) return { bar: true, cancel: true, reconnect: true };
  return { bar: state.phase === 'analyzing', cancel: false, reconnect: false };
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

type Open = (result: LinkResult) => unknown;

function show(store: Store): void {
  store.set({ phase: 'analyzing', busy: LINK_BUSY, analyzeJob: undefined });
}

/** Opens the file, or returns to the start screen; nothing when another open took over. */
async function finish(store: Store, result: LinkResult | undefined, open: Open): Promise<void> {
  if (!downloading(store.get())) return;
  if (result === undefined) store.set({ phase: 'empty', busy: undefined });
  else await open(result);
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
  let result: LinkResult | undefined;
  await resumeLink(
    store,
    (r) => {
      result = r;
    },
    io,
  );
  await finish(store, result, open);
}
