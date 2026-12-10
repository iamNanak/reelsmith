// What the AI Producer panels do: comments, named versions, joined clips and the opened clip's
// producer state. Every plan change comes back as a revise answer and lands as an undoable step.
import type { PlanIssue } from '@reelsmith/schema';
import { applyAnswer, ids, openClip, toast } from '../actions.js';
import { api, errorText } from '../api.js';
import type { CommentEntry, Store } from '../store.js';
import type { CommentAnchor } from './comment-anchor.js';
import { producerApi, type CommentAnswer } from './producer-api.js';

export interface CommentResult {
  readonly ok: boolean;
  readonly message?: string;
  readonly issues?: readonly PlanIssue[];
}

function updateComment(store: Store, id: number, patch: Partial<CommentEntry>): void {
  const comments = store.get().comments.map((c) => (c.id === id ? { ...c, ...patch } : c));
  store.set({ comments });
}

function issueText(issues: readonly PlanIssue[]): string {
  return issues.map((i) => (i.hint === undefined ? i.message : `${i.message} ${i.hint}`)).join(' ');
}

function commentFailed(store: Store, req: { id: number; answer: CommentAnswer }): CommentResult {
  const { answer } = req;
  store.set({ busy: undefined });
  const issues = answer.issues ?? [];
  const message = answer.message ?? (issues.length > 0 ? issueText(issues) : errorText(answer));
  const status = answer.understood === false ? 'unclear' : 'rejected';
  updateComment(store, req.id, { status, detail: message });
  return { ok: false, message, issues };
}

async function askProducer(
  store: Store,
  req: {
    id: number;
    text: string;
    anchor: CommentAnchor;
    current: { analysisId: string; planId: string };
  },
): Promise<CommentResult> {
  const { anchor, text } = req;
  const answer = await producerApi.comment({
    ...req.current,
    comment: text,
    target: anchor.target,
  });
  if (!answer.ok || !applyAnswer(store, answer, text))
    return commentFailed(store, { id: req.id, answer });
  const detail = answer.note ?? answer.changes?.join(' · ');
  updateComment(store, req.id, { status: 'applied', detail, source: answer.source });
  toast(store, text);
  return { ok: true };
}

export async function sendComment(
  store: Store,
  req: { text: string; anchor: CommentAnchor },
): Promise<CommentResult> {
  const current = ids(store);
  if (current === undefined) return { ok: false, message: 'Open a clip first.' };
  const id = (store.get().comments.at(-1)?.id ?? 0) + 1;
  const entry: CommentEntry = { id, text: req.text, about: req.anchor.about, status: 'pending' };
  store.set({ comments: [...store.get().comments, entry], busy: `Producer: ${req.text}` });
  try {
    return await askProducer(store, { ...req, id, current });
  } catch (error) {
    store.set({ busy: undefined });
    const message = error instanceof Error ? error.message : String(error);
    updateComment(store, id, { status: 'rejected', detail: message });
    return { ok: false, message };
  }
}

export async function saveVersion(store: Store, req: { name: string; thumb?: string }) {
  const current = ids(store);
  if (current === undefined || req.name.trim() === '') return;
  const answer = await producerApi.saveVersion({ ...current, ...req, name: req.name.trim() });
  if (answer.ok) {
    store.set({ versions: answer.versions });
    toast(store, `Saved version “${req.name.trim()}”`);
  } else toast(store, answer.error ?? 'Could not save the version', 'error');
}

export async function restoreVersion(store: Store, versionId: string): Promise<void> {
  const current = ids(store);
  const version = store.get().versions.find((v) => v.id === versionId);
  if (current === undefined || version === undefined) return;
  store.set({ busy: `Restoring “${version.name}”` });
  const answer = await producerApi.restore({ ...current, versionId });
  if (answer.unchanged === true) {
    store.set({ busy: undefined });
    toast(store, `Already at “${version.name}”`);
    return;
  }
  if (!applyAnswer(store, answer, `Restore “${version.name}”`)) return;
  const missing = answer.unrestorable ?? [];
  const note = missing.length > 0 ? ` (not restorable: ${missing.join(', ')})` : '';
  toast(store, `Restored “${version.name}” as a new step${note}`);
}

/** Loads the producer state of the clip that was just opened, and applies the brand kit if asked. */
export async function afterOpen(store: Store): Promise<void> {
  const { analysis } = store.get();
  if (analysis === undefined) return;
  const [versions, join, brand, log] = await Promise.all([
    producerApi.versions(analysis.id),
    producerApi.joinInfo(analysis.media.path),
    producerApi.brand(),
    api.history(analysis.id),
  ]);
  store.set({
    versions: versions.versions,
    segments: join.segments,
    brandKit: brand.kit,
    comments: [],
  });
  if (brand.kit.applyToNew && log.entries.length === 0) await applyBrand(store);
}

export async function applyBrand(store: Store): Promise<void> {
  const current = ids(store);
  const kit = store.get().brandKit;
  if (current === undefined || kit === undefined) return;
  store.set({ busy: `Brand kit “${kit.name}”` });
  const answer = await producerApi.applyBrand(current);
  if (answer.unchanged === true) {
    store.set({ busy: undefined });
    toast(store, 'The reel already follows the brand kit');
    return;
  }
  if (applyAnswer(store, answer, `Brand kit “${kit.name}”`))
    toast(store, `Applied brand kit “${kit.name}”`);
}

export async function joinAndOpen(store: Store, paths: readonly string[]): Promise<void> {
  store.set({ phase: 'analyzing', busy: `Joining ${String(paths.length)} clips` });
  const joined = await producerApi.join(paths);
  if (!joined.ok || joined.path === undefined) {
    store.set({ phase: store.get().plan === undefined ? 'empty' : 'ready', busy: undefined });
    toast(store, joined.error ?? 'Could not join the clips', 'error');
    return;
  }
  const path = joined.path;
  await openClip(store, () => api.open(path));
  await afterOpen(store);
}
