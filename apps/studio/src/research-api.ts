// Typed calls for the B-roll research routes (apps/studio/server/routes-research.ts).
import { errorText, type ToolAnswer } from './api.js';
import type { Command } from './commands.js';
import { call, type ImageAnswer } from './feature-api.js';
import type { RApproval, RItem, RRecord } from './inspector/research-model.js';

export interface DownloadAnswer extends ToolAnswer {
  readonly done?: readonly { fileName: string; path: string }[];
  readonly left?: readonly RItem[];
  readonly commands?: readonly (readonly string[])[];
}

export interface PlaceAnswer {
  readonly ok: boolean;
  readonly text?: string;
  readonly error?: unknown;
  readonly commands?: readonly Command[];
  /** place_broll_windows words its warnings as plain lines, not plan issues. */
  readonly warnings?: readonly string[];
}

const at = (path: string) => `/api/broll/research${path}`;

export const researchApi = {
  saved: (analysisId: string, researchId?: string) =>
    call<{ record: RRecord | null }>(
      at(
        `/${encodeURIComponent(analysisId)}${researchId === undefined ? '' : `?id=${encodeURIComponent(researchId)}`}`,
      ),
    ),
  start: (body: { analysisId: string; planId?: string; topic: string; subjects: string[] }) =>
    call<ToolAnswer>(at(''), body),
  log: (body: { researchId: string; candidates: readonly Record<string, unknown>[] }) =>
    call<ToolAnswer>(at('/candidates'), body),
  check: (
    body: { researchId: string; windows: readonly Record<string, unknown>[] },
    signal?: AbortSignal,
  ) => call<ImageAnswer>(at('/check'), body, signal),
  planDownload: (body: {
    researchId: string;
    kind: 'proxy' | 'sections';
    candidates?: string[];
    height?: number;
  }) => call<ToolAnswer & { approval?: RApproval }>(at('/download-plan'), body),
  download: (
    body: { researchId: string; approvalToken: string; dryRun: boolean },
    signal?: AbortSignal,
  ) => call<DownloadAnswer>(at('/download'), body, signal),
  place: (body: { researchId: string; planId?: string }) => call<PlaceAnswer>(at('/place'), body),
  credits: (body: { researchId: string; jobId: string }) =>
    call<ToolAnswer & { path?: string; text?: string }>(at('/credits'), body),
};

/** The error words of an answer whose extra fields do not fit ToolAnswer. */
export function answerError(a: { readonly text?: string; readonly error?: unknown }): string {
  return errorText({ ok: false, error: a.error, text: a.text ?? 'Something went wrong' });
}
