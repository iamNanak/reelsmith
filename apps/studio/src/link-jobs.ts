// A YouTube link download follows its background job: progress, resume after a reload, cancel.
import { toast } from './actions.js';
import { api, errorText, followJob, type JobView, type ToolAnswer } from './api.js';
import { stageWord } from './link-text.js';
import type { Store } from './store.js';

export interface LinkRequest {
  readonly url: string;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
}

export interface LinkIo {
  openLink: typeof api.openLink;
  cancel: typeof api.cancel;
  follow: typeof followJob;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined;
}

export const LINK_STORAGE_KEY = 'reelsmith.linkJob';

type Saved = LinkRequest & { readonly jobId: string; readonly title?: string };

function defaultStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

function defaultIo(): LinkIo {
  return {
    openLink: api.openLink,
    cancel: api.cancel,
    follow: followJob,
    storage: defaultStorage(),
  };
}

function write(io: LinkIo, value: string | undefined): void {
  try {
    if (value === undefined) io.storage?.removeItem(LINK_STORAGE_KEY);
    else io.storage?.setItem(LINK_STORAGE_KEY, value);
  } catch {
    // Storage can be blocked; the download still runs, it just will not resume after a reload.
  }
}

function readSaved(io: LinkIo): Saved | undefined {
  try {
    const raw = io.storage?.getItem(LINK_STORAGE_KEY);
    if (raw === null || raw === undefined || raw === '') return undefined;
    const parsed = JSON.parse(raw) as Partial<Saved> | null;
    return typeof parsed?.jobId === 'string' ? (parsed as Saved) : undefined;
  } catch {
    return undefined;
  }
}

function clearSaved(io: LinkIo): void {
  write(io, undefined);
}

function pathOf(done: Record<string, unknown>): string | undefined {
  const download = done['download'];
  if (typeof download !== 'object' || download === null) return undefined;
  const path = (download as { path?: unknown }).path;
  return typeof path === 'string' ? path : undefined;
}

function isAborted(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ABORTED'
  );
}

/** Follows the job in the progress bar. The path when it finished; otherwise the reason is shown. */
async function follow(store: Store, jobId: string, io: LinkIo): Promise<string | undefined> {
  const onProgress = (job: JobView) => {
    store.set({ analyzeJob: { ...job, stage: stageWord(job.stage) } });
  };
  try {
    const done = await io.follow(jobId, onProgress);
    const path = done['state'] === 'succeeded' ? pathOf(done) : undefined;
    if (path === undefined) {
      const stopped = done['state'] === 'cancelled' || isAborted(done['error']);
      toast(store, stopped ? 'Download cancelled' : errorText(done as ToolAnswer), 'error');
    }
    return path;
  } catch {
    toast(store, 'Lost the download progress', 'error');
    return undefined;
  } finally {
    clearSaved(io);
    store.set({ analyzeJob: undefined });
  }
}

/** The path when the video is ready; undefined when the link was refused, failed or cancelled. */
export async function startLink(
  store: Store,
  req: LinkRequest,
  io: LinkIo = defaultIo(),
): Promise<string | undefined> {
  let answer: ToolAnswer;
  try {
    answer = await io.openLink({
      url: req.url,
      ...(req.from === undefined ? {} : { from: req.from }),
      ...(req.to === undefined ? {} : { to: req.to }),
    });
  } catch (error) {
    toast(store, error instanceof Error ? error.message : String(error), 'error');
    return undefined;
  }
  if (!answer.ok) {
    toast(store, errorText(answer), 'error');
    return undefined;
  }
  const { jobId, path } = answer;
  if (typeof jobId !== 'string') return typeof path === 'string' ? path : undefined;
  const title = typeof answer['title'] === 'string' ? { title: answer['title'] } : {};
  write(io, JSON.stringify({ ...req, jobId, ...title } satisfies Saved));
  return follow(store, jobId, io);
}

/** Cancels the saved download; the followed job then ends as cancelled. */
export async function cancelLink(io: LinkIo = defaultIo()): Promise<void> {
  const saved = readSaved(io);
  if (saved === undefined) return;
  try {
    await io.cancel(saved.jobId);
  } catch {
    // The job keeps running; the person can press Cancel again.
  }
}

/** After a reload: keep following the saved download, then open the file. */
export async function resumeLink(
  store: Store,
  open: (path: string) => void,
  io: LinkIo = defaultIo(),
): Promise<void> {
  const saved = readSaved(io);
  if (saved === undefined) return;
  const path = await follow(store, saved.jobId, io);
  if (path !== undefined) open(path);
}
