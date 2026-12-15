// Opening a clip by path, by a dropped file or from a download, and trying the last open again.
import { openClip } from './actions.js';
import { api } from './api.js';
import type { LinkResult } from './link-jobs.js';
import { failureFromError } from './open-failure.js';
import { afterOpen } from './producer/producer-actions.js';
import { producerApi } from './producer/producer-api.js';
import type { Store } from './store.js';

let lastOpen: ((store: Store) => Promise<void>) | undefined;

/** Opens a file: analyse, then a plan (or Pick a moment for a long source). */
export function openPath(store: Store, path: string, title?: string): Promise<void> {
  lastOpen = (s) => openPath(s, path, title);
  return openClip(store, () => api.open(path), title).then(() => afterOpen(store));
}

/** Copies a dropped video into the studio's folder, then opens it under its own name. */
export function openFile(store: Store, file: File): Promise<void> {
  store.set({ busy: `Copying ${file.name} in`, openError: undefined });
  return producerApi
    .upload(file)
    .then((path) => {
      store.set({ busy: undefined });
      return openPath(store, path, file.name.replace(/\.[^.]+$/, ''));
    })
    .catch((error: unknown) => {
      lastOpen = (s) => openFile(s, file);
      store.set({ busy: undefined, openError: failureFromError(error) });
    });
}

/** Opens a downloaded video with its title. */
export const openDownload = (store: Store) => (result: LinkResult) =>
  openPath(store, result.path, result.title);

/** Runs the last open again; with none to repeat, just clears the message. */
export function retryOpen(store: Store): Promise<void> {
  if (lastOpen !== undefined) return lastOpen(store);
  store.set({ openError: undefined });
  return Promise.resolve();
}
