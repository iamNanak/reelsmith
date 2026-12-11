// Typed calls for the newer bridge routes: B-roll, shorts, brand vocabulary, cut notes, render
// options and the sound kit. Long calls take an AbortSignal; aborting cancels the tool.
import type { PlanAnswer, ToolAnswer } from './api.js';
import type { Command } from './commands.js';
import type { FootageFileView } from './inspector/footage-model.js';
import type { RenderOptions } from './render-options.js';

export interface LabelledImage {
  readonly src: string;
  readonly label: string;
}

export interface ImageAnswer extends ToolAnswer {
  readonly images: readonly LabelledImage[];
}

export interface FootageAnswer extends ToolAnswer {
  readonly files?: readonly FootageFileView[];
  readonly pending?: readonly string[];
}

export interface PlacingAnswer extends ToolAnswer {
  readonly commands?: readonly Command[];
}

export async function call<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const init: RequestInit =
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        };
  const res = await fetch(path, { ...init, ...(signal === undefined ? {} : { signal }) });
  const json = (await res.json()) as T & { error?: unknown };
  if (!res.ok && typeof json.error === 'string') throw new Error(json.error);
  return json;
}

const id = encodeURIComponent;

export const featureApi = {
  brollPlan: (body: { analysisId: string; planId?: string; cadence?: string; routes?: string[] }) =>
    call<ToolAnswer>('/api/broll/plan', body),
  brollSource: (body: { planBrollId: string; approve: readonly unknown[] }, signal?: AbortSignal) =>
    call<ImageAnswer & PlacingAnswer>('/api/broll/source', body, signal),
  brollGet: (body: { picks: readonly unknown[]; planId?: string }, signal?: AbortSignal) =>
    call<PlacingAnswer>('/api/broll/get', body, signal),
  brollFind: (
    body: { analysisId: string; planId?: string; searches: unknown[]; perMoment?: number },
    signal?: AbortSignal,
  ) => call<ImageAnswer>('/api/broll/find', body, signal),
  brollCheck: (body: { planId: string; jobId?: string }) =>
    call<ImageAnswer>('/api/broll/check', body),
  brollFootage: (body: { file?: string; lengthMs?: number }, signal?: AbortSignal) =>
    call<FootageAnswer>('/api/broll/footage', body, signal),
  brollFolder: () =>
    call<{ dir: string; files: { id: string; path: string; name: string; video: boolean }[] }>(
      '/api/broll/folder',
    ),
  brandVocabulary: (body: { add?: unknown[]; remove?: string[] }) =>
    call<ToolAnswer>('/api/brand-vocabulary', body),
  findClips: (
    body: { analysisId: string; prompt?: string; length?: string },
    signal?: AbortSignal,
  ) => call<ToolAnswer>('/api/clips/find', body, signal),
  clipToPlan: (body: { analysisId: string; clipId: string; canvases: string[]; cover: boolean }) =>
    call<PlanAnswer & { planAnalysis?: string }>('/api/clips/plan', body),
  cutNotes: (analysisId: string) => call<{ notes: unknown }>(`/api/cut-notes/${id(analysisId)}`),
  renderOptions: (analysisId: string) =>
    call<{ options: RenderOptions }>(`/api/render-options/${id(analysisId)}`),
  saveRenderOptions: (analysisId: string, options: RenderOptions) =>
    call<ToolAnswer>(`/api/render-options/${id(analysisId)}`, { options }),
  styleCaptions: (styleId: string) =>
    call<{ captions: unknown }>(`/api/style/${id(styleId)}/captions`),
};

export const sfxUrl = (soundId: string): string => `/api/sfx/${id(soundId)}`;

export const fontUrl = (styleId: string, file: string): string =>
  `/api/style/${id(styleId)}/fonts/${id(file.replace(/^fonts\//u, ''))}`;

/** True when the error is ours: the user pressed Cancel. */
export function wasCancelled(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}
