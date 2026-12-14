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

/** A downloaded video: its saved path and, when the engine named it, the video's title. */
export interface LinkResult {
  readonly path: string;
  readonly title?: string;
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

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** The path and title of a finished job; `fallback` is the title the first answer gave. */
function resultOf(done: Record<string, unknown>, fallback?: string): LinkResult | undefined {
  const download = done['download'];
  if (typeof download !== 'object' || download === null) return undefined;
  const { path, title } = download as { path?: unknown; title?: unknown };
  if (typeof path !== 'string') return undefined;
  const named = text(title) ?? fallback;
  return named === undefined ? { path } : { path, title: named };
}

function errorCode(done: Record<string, unknown>): unknown {
  const error = done['error'];
  return typeof error === 'object' && error !== null
    ? (error as { code?: unknown }).code
    : undefined;
}

/** Only the follow that owns the saved job may clear it; a different job is never cleared. */
function clearIfOwner(io: LinkIo, jobId: string): void {
  if (readSaved(io)?.jobId === jobId) clearSaved(io);
}

function reportEnd(store: Store, done: Record<string, unknown>): void {
  const code = errorCode(done);
  if (code === 'JOB_NOT_FOUND') return; // The server forgot the job: nothing to tell the person.
  const stopped = done['state'] === 'cancelled' || code === 'ABORTED';
  toast(store, stopped ? 'Download cancelled' : errorText(done as ToolAnswer), 'error');
}

/**
 * Follows the job in the progress bar. The path when it finished; otherwise the reason is shown.
 * The saved job is cleared only when the job reached an end; a lost stream keeps it for a reload.
 * `done.download.path` comes from `resultFields` in packages/mcp job-result-text.ts.
 */
async function follow(
  store: Store,
  job: { jobId: string; title?: string | undefined },
  io: LinkIo,
): Promise<LinkResult | undefined> {
  const { jobId } = job;
  const onProgress = (view: JobView) => {
    store.set({ analyzeJob: { ...view, stage: stageWord(view.stage) } });
  };
  followed.add(jobId);
  try {
    const done = await io.follow(jobId, onProgress);
    clearIfOwner(io, jobId);
    const result = done['state'] === 'succeeded' ? resultOf(done, job.title) : undefined;
    if (result === undefined) reportEnd(store, done);
    return result;
  } catch {
    toast(store, 'Lost the download progress. Reconnect or cancel it below.', 'error');
    return undefined;
  } finally {
    followed.delete(jobId);
    store.set({ analyzeJob: undefined });
  }
}

let starting = false;
/** Cancel was pressed while the engine was still probing: no job id to cancel yet. */
let cancelAsked = false;
/** Jobs a follow in this page is watching; that follow clears them when they end. */
const followed = new Set<string>();

/** Read through a call: Cancel can flip it while `begin` awaits the engine. */
function cancelPending(): boolean {
  return cancelAsked;
}

async function ask(store: Store, req: LinkRequest, io: LinkIo): Promise<ToolAnswer | undefined> {
  try {
    return await io.openLink({
      url: req.url,
      ...(req.from === undefined ? {} : { from: req.from }),
      ...(req.to === undefined ? {} : { to: req.to }),
    });
  } catch (error) {
    toast(store, error instanceof Error ? error.message : String(error), 'error');
    return undefined;
  }
}

function saveJob(io: LinkIo, req: LinkRequest, answer: ToolAnswer): void {
  const { jobId, title } = answer;
  if (!answer.ok || typeof jobId !== 'string') return;
  const named = typeof title === 'string' ? { title } : {};
  write(io, JSON.stringify({ ...req, jobId, ...named } satisfies Saved));
}

/** Asks the engine and saves a queued job, all before `starting` is released. */
async function begin(
  store: Store,
  at: { req: LinkRequest; io: LinkIo },
): Promise<ToolAnswer | undefined> {
  starting = true;
  cancelAsked = false;
  try {
    const answer = await ask(store, at.req, at.io);
    if (answer !== undefined && !cancelPending()) saveJob(at.io, at.req, answer);
    return answer;
  } finally {
    starting = false;
  }
}

/** Cancel came before the job id: cancel the job now that its id is here, open nothing. */
async function cancelLate(store: Store, answer: ToolAnswer, io: LinkIo): Promise<undefined> {
  cancelAsked = false;
  const { jobId } = answer;
  if (answer.ok && typeof jobId === 'string') await io.cancel(jobId).catch(() => undefined);
  toast(store, 'Download cancelled', 'error');
  return undefined;
}

/** The video when it is ready; undefined when the link was refused, failed or cancelled. */
export async function startLink(
  store: Store,
  req: LinkRequest,
  io: LinkIo = defaultIo(),
): Promise<LinkResult | undefined> {
  if (starting || readSaved(io) !== undefined) {
    toast(store, 'A download is already running', 'error');
    return undefined;
  }
  const answer = await begin(store, { req, io });
  if (answer === undefined) return undefined;
  if (cancelPending()) return cancelLate(store, answer, io);
  return settle(store, answer, io);
}

/** Follows a queued job, or hands back a video that was already there. */
async function settle(
  store: Store,
  answer: ToolAnswer,
  io: LinkIo,
): Promise<LinkResult | undefined> {
  const { jobId, path } = answer;
  const title = text(answer['title']);
  if (answer.ok && typeof jobId === 'string') return follow(store, { jobId, title }, io);
  if (answer.ok && typeof path === 'string')
    return title === undefined ? { path } : { path, title };
  toast(store, answer.ok ? 'The download did not start.' : errorText(answer), 'error');
  return undefined;
}

/**
 * Cancels the download. Before its job id exists, the cancel waits for it (startLink). A job
 * nobody follows any more (a lost stream) is cleared here, since no follow will see it end.
 */
export async function cancelLink(store: Store, io: LinkIo = defaultIo()): Promise<void> {
  const saved = readSaved(io);
  if (saved === undefined) {
    if (starting) cancelAsked = true;
    return;
  }
  try {
    await io.cancel(saved.jobId);
  } catch {
    toast(store, 'Could not cancel the download. Try again.', 'error');
    return;
  }
  if (followed.has(saved.jobId)) return;
  clearIfOwner(io, saved.jobId);
  toast(store, 'Download cancelled', 'error');
}

/** Whether a download from an earlier page load is saved (resumeLink would follow it). */
export function hasSavedLink(io: LinkIo = defaultIo()): boolean {
  return readSaved(io) !== undefined;
}

/** After a reload: keep following the saved download, then open the file. */
export async function resumeLink(
  store: Store,
  open: (result: LinkResult) => void,
  io: LinkIo = defaultIo(),
): Promise<void> {
  const saved = readSaved(io);
  if (saved === undefined) return;
  const result = await follow(store, { jobId: saved.jobId, title: saved.title }, io);
  if (result !== undefined) open(result);
}
