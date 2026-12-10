// Typed calls to the bridge's AI Producer routes.
import type { PlanIssue, StyleProfile } from '@reelsmith/schema';
import type { PlanAnswer } from '../api.js';

export type CommentTarget =
  | { readonly kind: 'words'; readonly startWord: number; readonly endWord: number }
  | {
      readonly kind: 'item';
      readonly path: string;
      readonly startMs: number;
      readonly endMs: number;
    };

export interface CommentAnswer extends PlanAnswer {
  readonly understood?: boolean;
  readonly message?: string;
  readonly source?: string;
  readonly note?: string;
}

export interface VersionView {
  readonly id: string;
  readonly name: string;
  readonly planId: string;
  readonly createdAt: string;
  readonly thumb?: string;
}

export interface RestoreAnswer extends PlanAnswer {
  readonly unchanged?: boolean;
  readonly exact?: boolean;
  readonly unrestorable?: readonly string[];
}

export interface Segment {
  readonly path: string;
  readonly startMs: number;
  readonly endMs: number;
}

export interface BrandKitView {
  readonly name: string;
  readonly colours: readonly string[];
  readonly logoPath?: string;
  readonly introPath?: string;
  readonly outroPath?: string;
  readonly musicTrackId?: string;
  readonly musicGainDb?: number;
  readonly captionPreset?: string;
  readonly fontIds: readonly string[];
  readonly vocabulary: readonly { from: string; to: string }[];
  readonly applyToNew: boolean;
}

export interface LearnAnswer {
  readonly ok: boolean;
  readonly error?: unknown;
  readonly text?: string;
  readonly profile?: StyleProfile;
  readonly reference?: string;
  readonly warnings?: readonly PlanIssue[];
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const init: RequestInit =
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        };
  const res = await fetch(path, init);
  return (await res.json()) as T;
}

interface Ids {
  readonly analysisId: string;
  readonly planId: string;
}

export const producerApi = {
  comment: (req: Ids & { comment: string; target: CommentTarget }) =>
    call<CommentAnswer>('/api/comment', req),
  versions: (analysisId: string) =>
    call<{ versions: VersionView[] }>(`/api/versions/${encodeURIComponent(analysisId)}`),
  saveVersion: (req: Ids & { name: string; thumb?: string }) =>
    call<{ ok: boolean; versions: VersionView[]; error?: string }>('/api/versions', req),
  restore: (req: Ids & { versionId: string }) => call<RestoreAnswer>('/api/versions/restore', req),
  join: (paths: readonly string[]) =>
    call<{ ok: boolean; path?: string; segments?: Segment[]; error?: string }>('/api/join', {
      paths,
    }),
  joinInfo: (path: string) =>
    call<{ segments: Segment[] }>(`/api/join-info?path=${encodeURIComponent(path)}`),
  learn: (req: { link?: string; path?: string; name: string }) =>
    call<LearnAnswer>('/api/style/learn', req),
  applyStyle: (req: Ids & { profile: StyleProfile }) => call<PlanAnswer>('/api/style/apply', req),
  brand: () => call<{ kit: BrandKitView }>('/api/brand'),
  saveBrand: (kit: BrandKitView) => call<{ ok: boolean; kit: BrandKitView }>('/api/brand', kit),
  applyBrand: (req: Ids) => call<PlanAnswer & { unchanged?: boolean }>('/api/brand/apply', req),
  installFonts: () => call<{ ok: boolean; text?: string }>('/api/brand/fonts', {}),
  upload: async (file: File): Promise<string> => {
    const res = await fetch(`/api/upload?name=${encodeURIComponent(file.name)}`, {
      method: 'POST',
      body: file,
    });
    const body = (await res.json()) as { path?: string; error?: string };
    if (body.path === undefined) throw new Error(body.error ?? 'Upload failed');
    return body.path;
  },
};
