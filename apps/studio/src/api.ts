// Typed calls to the studio bridge (/api on the same origin).
import type { Analysis, EditPlan, PlanIssue } from '@reelsmith/schema';
import type { Command } from './commands.js';

export interface JobView {
  readonly jobId: string;
  readonly state: string;
  readonly stage: string;
  readonly percent: number;
}

export interface RenderOutput {
  readonly canvas: string;
  readonly outputPath: string;
  readonly shareOutputPath?: string;
  readonly previousPath?: string;
}

export interface ToolAnswer extends Record<string, unknown> {
  readonly ok: boolean;
  readonly text?: string;
  readonly error?: unknown;
  readonly issues?: readonly PlanIssue[];
  readonly warnings?: readonly PlanIssue[];
}

export interface PlanAnswer extends ToolAnswer {
  readonly planId?: string;
  readonly plan?: EditPlan;
  readonly changes?: readonly string[];
  readonly history?: readonly string[];
}

export interface StyleInfo {
  readonly id: string;
  readonly title: string;
  readonly captionPresets: readonly {
    id: string;
    label: string;
    isDefault?: boolean;
    description?: string;
  }[];
  readonly hookPresets: readonly {
    id: string;
    label: string;
    palettes: readonly string[];
    positions: readonly string[];
  }[];
}

export interface AssetsInfo {
  readonly styles: readonly StyleInfo[];
  readonly templates: readonly {
    id: string;
    summary: string;
    layouts: readonly string[];
    example: unknown;
  }[];
  readonly luts: readonly { id: string; title: string }[];
  readonly sounds: readonly {
    id: string;
    title: string;
    category?: string;
    durationMs?: number;
    aliasOf?: string;
  }[];
  readonly musicTracks: readonly {
    id: string;
    title: string;
    installed: boolean;
    moods: readonly string[];
    bpm: number;
    firstBeatMs: number;
    durationMs: number;
    sizeBytes: number;
    beatStrength?: number;
  }[];
  readonly profiles: readonly string[];
  readonly canvases: readonly string[];
  readonly downloads: readonly {
    id: string;
    kind: string;
    title: string;
    state: string;
    licence: string;
    downloadBytes: number;
  }[];
}

async function request<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const init: RequestInit =
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        };
  const res = await fetch(path, signal === undefined ? init : { ...init, signal });
  const json = (await res.json()) as T & { error?: unknown };
  if (!res.ok && typeof json.error === 'string') throw new Error(json.error);
  return json;
}

/** One draft window asked of the engine; `options` are the render's sound and look options. */
export interface DraftAsk {
  readonly planId: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly canvas?: string;
  readonly scale?: 0.25 | 0.5 | 1;
  readonly stride?: 1 | 2 | 'auto';
  readonly audio?: boolean;
  readonly options?: object;
}

export interface DraftReply extends ToolAnswer {
  readonly videoPath?: string;
  readonly audioPath?: string;
  readonly audioMime?: string;
  /** The audio master's AAC priming: set the audio buffer's `timestampOffset = -audioPrimingSec`. */
  readonly audioPrimingSec?: number;
  /** Why the audio master is missing when the window itself was drawn. */
  readonly audioError?: { readonly code: string; readonly message: string; readonly hint?: string };
  /** The window's first frame, counted in FULL-RATE output frames of the reel (not in `fps`). */
  readonly firstFrame?: number;
  /** How many frames the window file holds (at `fps`). */
  readonly frameCount?: number;
  /** Frames per second of the window FILE, unrounded: the reel's rate over the stride (14.985 at 29.97 fps). */
  readonly fps?: number;
  /**
   * Exact time of the window's first frame: where its timestamp 0 goes (may be fractional).
   * Place windows by this, never by firstFrame / fps. See tests/contracts/render-draft-replies.json.
   */
  readonly startMs?: number;
  readonly endMs?: number;
  readonly mime?: string;
  readonly cached?: boolean;
}

export const api = {
  draft: (ask: DraftAsk, signal?: AbortSignal) => request<DraftReply>('/api/draft', ask, signal),
  open: (path: string) => request<ToolAnswer>('/api/open', { path }),
  openLink: (req: { url: string; from?: string; to?: string }) =>
    request<ToolAnswer>('/api/open-link', req),
  story: (body: { script: string; title?: string; styleId?: string }) =>
    request<ToolAnswer>('/api/story', body),
  analysis: (id: string) =>
    request<{ analysis: Analysis }>(`/api/analysis/${encodeURIComponent(id)}`),
  history: (analysisId: string) =>
    request<{ entries: { planId: string; description: string }[]; cursor: number }>(
      `/api/history/${encodeURIComponent(analysisId)}`,
    ),
  plan: (analysisId: string, planId: string) =>
    request<PlanAnswer>(
      `/api/plan/${encodeURIComponent(analysisId)}/${encodeURIComponent(planId)}`,
    ),
  planEdit: (analysisId: string, plan: unknown) =>
    request<PlanAnswer>('/api/plan', { analysisId, plan }),
  revise: (req: {
    analysisId: string;
    planId: string;
    commands: readonly Command[];
    description?: string;
  }) => request<PlanAnswer>('/api/revise', req),
  undo: (analysisId: string, planId: string) =>
    request<PlanAnswer>('/api/undo', { analysisId, planId }),
  redo: (analysisId: string, planId: string) =>
    request<PlanAnswer>('/api/redo', { analysisId, planId }),
  render: (planId: string, force: boolean, options: object = {}) =>
    request<ToolAnswer>('/api/render', { planId, force, options }),
  cancel: (jobId: string) =>
    request<ToolAnswer>(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {}),
  look: (body: {
    jobId?: string;
    outputPath?: string;
    atMs?: number[];
    size?: string;
    canvas?: string;
  }) => request<ToolAnswer & { images: string[] }>('/api/look', body),
  assets: () => request<ToolAnswer & AssetsInfo>('/api/assets'),
  install: (body: { ids?: readonly string[]; kind?: string; all?: boolean }) =>
    request<ToolAnswer>('/api/assets/install', body),
  subtitles: (body: { jobId: string; formats: string[]; translation: boolean }) =>
    request<ToolAnswer>('/api/subtitles', body),
  moments: (analysisId: string) => request<ToolAnswer>('/api/moments', { analysisId }),
  cloneStyle: (body: { files: string[]; name: string }) =>
    request<ToolAnswer>('/api/clone-style', body),
};

export function mediaUrl(path: string): string {
  return `/api/media?path=${encodeURIComponent(path)}`;
}

function text(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

export function jobView(answer: Record<string, unknown>): JobView {
  const percent = answer['percent'];
  return {
    jobId: text(answer['jobId'], ''),
    state: text(answer['state'], 'queued'),
    stage: text(answer['stage'], ''),
    percent: typeof percent === 'number' ? percent : 0,
  };
}

/** Follows a job over SSE; resolves with the final status. Abort to stop following. */
export function followJob(
  jobId: string,
  onProgress: (job: JobView) => void,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const source = new EventSource(`/api/jobs/${encodeURIComponent(jobId)}/events`);
    const close = () => {
      source.close();
    };
    signal?.addEventListener('abort', close);
    source.addEventListener('progress', (event) => {
      onProgress(
        jobView(JSON.parse((event as MessageEvent<string>).data) as Record<string, unknown>),
      );
    });
    source.addEventListener('done', (event) => {
      close();
      resolve(JSON.parse((event as MessageEvent<string>).data) as Record<string, unknown>);
    });
    source.addEventListener('error', () => {
      close();
      reject(new Error('Lost the job progress stream'));
    });
  });
}

/**
 * Studio wording for engine hints that are written for an agent ("drag the file into the
 * chat"). Used only where the engine sent a hint, so a hintless error stays hintless.
 */
const PASTE_PATH =
  'Check the path and paste the file’s full path here (on a Mac: hold ⌥ Option, right-click the file in Finder and choose “Copy … as Pathname”).';

const STUDIO_HINTS: Readonly<Record<string, string>> = {
  CLIP_NOT_FOUND: PASTE_PATH,
  BROLL_FILE_NOT_FOUND: PASTE_PATH,
  CLIP_NOT_READABLE:
    'Open System Settings → Privacy & Security → Files and Folders (or Full Disk Access) and allow the app you started Reelsmith Studio from (Terminal, iTerm, VS Code…) to read that folder, then try again. Or move the clip to ~/Movies.',
  DOWNLOADER_MISSING:
    'Install yt-dlp: on a Mac run brew install yt-dlp (Windows: winget install yt-dlp), then try again.',
  DOWNLOADER_OUTDATED: 'Update yt-dlp: brew upgrade yt-dlp, or yt-dlp -U.',
  LINK_BOT_CHECK:
    "YouTube asked to confirm you're not a bot. Update yt-dlp, install deno (brew install deno), turn off any VPN, then try again.",
  LINK_RANGE_NEEDS_FFMPEG:
    'Install ffmpeg (brew install ffmpeg) to download part of a video, or leave From and To empty.',
  DISK_FULL: 'Free some disk space, or download a shorter part with From and To.',
};

function studioHint(e: { code?: string; hint?: string }): string | undefined {
  if (e.hint === undefined || e.hint === '' || e.code === undefined) return e.hint;
  return STUDIO_HINTS[e.code] ?? e.hint;
}

export function errorText(answer: ToolAnswer): string {
  if (typeof answer.error === 'string') return answer.error;
  if (answer.error !== undefined && typeof answer.error === 'object') {
    const e = answer.error as { code?: string; message?: string; hint?: string };
    return [e.message, studioHint(e)].filter(Boolean).join(' — ');
  }
  return answer.text ?? 'Something went wrong';
}
