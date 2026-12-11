// Installs follow their background job: progress, resume after a reload, cancel.
import { toast } from './actions.js';
import { api, errorText, followJob, type JobView, type ToolAnswer } from './api.js';
import {
  installErrorText,
  installKey,
  type InstallRun,
  type InstallSelection,
} from './install-text.js';
import type { Store } from './store.js';

export type { InstallRun } from './install-text.js';

export interface InstallIo {
  install: typeof api.install;
  assets: typeof api.assets;
  cancel: typeof api.cancel;
  follow: typeof followJob;
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined;
}

export const INSTALLS_STORAGE_KEY = 'reelsmith.installs';

function defaultStorage(): Pick<Storage, 'getItem' | 'setItem'> | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

function defaultIo(): InstallIo {
  return {
    install: api.install,
    assets: api.assets,
    cancel: api.cancel,
    follow: followJob,
    storage: defaultStorage(),
  };
}

type Saved = Pick<InstallRun, 'key' | 'selection' | 'jobId'>;

function persist(store: Store, io: InstallIo): void {
  const saved: Saved[] = store
    .get()
    .installs.map(({ key, selection, jobId }) => ({ key, selection, jobId }));
  try {
    io.storage?.setItem(INSTALLS_STORAGE_KEY, JSON.stringify(saved));
  } catch {
    // Storage can be blocked; the install still runs, it just will not resume after a reload.
  }
}

function readSaved(io: InstallIo): Saved[] {
  try {
    const parsed: unknown = JSON.parse(io.storage?.getItem(INSTALLS_STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed)
      ? (parsed as Saved[]).filter((s) => typeof s.key === 'string' && typeof s.jobId === 'string')
      : [];
  } catch {
    return [];
  }
}

/**
 * Adding, removing or failing a run bumps panelTick so the open tab redraws its buttons.
 * Progress ticks do not: the progress bar updates its own nodes instead of rebuilding the tab.
 */
function setInstalls(store: Store, installs: readonly InstallRun[], structural = true): void {
  store.set(structural ? { installs, panelTick: store.get().panelTick + 1 } : { installs });
}

function patchRun(store: Store, key: string, patch: Partial<InstallRun>): void {
  setInstalls(
    store,
    store.get().installs.map((r) => (r.key === key ? { ...r, ...patch } : r)),
    'error' in patch,
  );
}

function removeRun(store: Store, key: string, io: InstallIo): void {
  setInstalls(
    store,
    store.get().installs.filter((r) => r.key !== key),
  );
  persist(store, io);
}

async function refreshAssets(store: Store, io: InstallIo): Promise<void> {
  try {
    const assets = await io.assets();
    if (assets.ok) store.set({ assets });
  } catch {
    // The list stays as it was; the next open of the tab asks again.
  }
}

function fileCount(run: InstallRun, answer: Record<string, unknown>): number {
  const installed = answer['installed'];
  if (Array.isArray(installed) && installed.length > 0) return installed.length;
  return run.selection.ids?.length ?? 1;
}

function isAborted(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ABORTED'
  );
}

async function finishRun(
  store: Store,
  at: { run: InstallRun; io: InstallIo },
  answer: Record<string, unknown>,
): Promise<void> {
  const { run, io } = at;
  const state = answer['state'];
  if (state === 'succeeded') {
    await refreshAssets(store, io);
    removeRun(store, run.key, io);
    const n = fileCount(run, answer);
    toast(store, `Installed ${String(n)} file${n === 1 ? '' : 's'}`);
  } else if (state === 'cancelled' || isAborted(answer['error'])) {
    removeRun(store, run.key, io);
    toast(store, 'Download cancelled — Install again resumes it');
  } else {
    patchRun(store, run.key, { error: installErrorText(answer['error']) });
  }
}

async function follow(store: Store, run: InstallRun, io: InstallIo): Promise<void> {
  try {
    const onProgress = (job: JobView) => {
      patchRun(store, run.key, { percent: job.percent, stage: job.stage });
    };
    await finishRun(store, { run, io }, await io.follow(run.jobId, onProgress));
  } catch {
    patchRun(store, run.key, { error: 'Lost the download progress — Retry' });
  }
}

export async function startInstall(
  store: Store,
  sel: InstallSelection,
  io: InstallIo = defaultIo(),
): Promise<void> {
  const key = installKey(sel);
  if (store.get().installs.some((r) => r.key === key && r.error === undefined)) return;
  let answer: ToolAnswer;
  try {
    answer = await io.install(sel);
  } catch (error) {
    toast(store, installErrorText(error), 'error');
    return;
  }
  const jobId = answer['jobId'];
  if (typeof jobId !== 'string') {
    if (answer.ok) await refreshAssets(store, io);
    if (answer.ok) removeRun(store, key, io);
    toast(store, answer.ok ? 'Installed' : errorText(answer), answer.ok ? 'info' : 'error');
    return;
  }
  const run: InstallRun = { key, selection: sel, jobId, percent: 0, stage: 'queued' };
  setInstalls(store, [...store.get().installs.filter((r) => r.key !== key), run]);
  persist(store, io);
  await follow(store, run, io);
}

/** After a reload: pick the saved downloads up again and follow their jobs. */
export function resumeInstalls(store: Store, io: InstallIo = defaultIo()): void {
  const runs: InstallRun[] = readSaved(io).map((s) => ({ ...s, percent: 0, stage: 'queued' }));
  if (runs.length === 0) return;
  setInstalls(store, runs);
  for (const run of runs) void follow(store, run, io);
}

export async function cancelInstall(
  store: Store,
  key: string,
  io: InstallIo = defaultIo(),
): Promise<void> {
  const run = store.get().installs.find((r) => r.key === key);
  if (run === undefined) return;
  try {
    await io.cancel(run.jobId);
  } catch (error) {
    toast(store, installErrorText(error), 'error');
  }
}
