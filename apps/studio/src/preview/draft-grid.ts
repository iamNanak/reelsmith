// The fixed 6 s grid drafts are made on: which windows the playhead needs, and a cache key per window.

export const WINDOW_MS = 6000;

/**
 * The reel's last window. A tail shorter than two reel frames holds no frame a stride-2 draft
 * would draw (the engine answers DRAFT_OUT_OF_RANGE), so the window before it takes it over.
 */
function lastWindow(durationMs: number, frameMs: number): number {
  const last = Math.max(0, Math.ceil(durationMs / WINDOW_MS) - 1);
  return last > 0 && durationMs - last * WINDOW_MS < 2 * frameMs ? last - 1 : last;
}

/** The window holding `ms`; with the reel's length and frame time, a short tail joins the window before. */
export function windowOf(ms: number, reel?: { durationMs: number; frameMs?: number }): number {
  const window = Math.floor(ms / WINDOW_MS);
  return reel === undefined
    ? window
    : Math.min(window, lastWindow(reel.durationMs, reel.frameMs ?? 0));
}

/**
 * The start and end of one window, cut short at the end of the reel; undefined past the end. The
 * last window runs to the reel's end (at most two frames past the 6 s grid; drafts take 10 s).
 */
export function windowRange(
  index: number,
  durationMs: number,
  frameMs = 0,
): { startMs: number; endMs: number } | undefined {
  const startMs = index * WINDOW_MS;
  if (!Number.isInteger(index) || index < 0 || startMs >= durationMs) return undefined;
  const last = lastWindow(durationMs, frameMs);
  if (index > last) return undefined;
  return {
    startMs,
    endMs: index === last ? durationMs : Math.min(startMs + WINDOW_MS, durationMs),
  };
}

export interface WantedRequest {
  readonly playheadMs: number;
  readonly durationMs: number;
  /** One reel frame, so a short tail is not a window of its own. */
  readonly frameMs?: number;
  readonly playing: boolean;
  readonly rate: number;
}

/** The playhead's window first, then the ones ahead: one when paused, about 2 s of play per rate step. */
export function wantedWindows(req: WantedRequest): number[] {
  const first = windowOf(req.playheadMs, req);
  const ahead = req.playing ? Math.ceil(2 * req.rate) : 1;
  const wanted: number[] = [];
  for (let w = first; w <= first + ahead; w += 1) {
    if (windowRange(w, req.durationMs, req.frameMs) !== undefined) wanted.push(w);
  }
  return wanted;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b, 'en'));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return value === undefined ? 'null' : JSON.stringify(value);
}

export interface DraftKeyParts {
  readonly planId: string;
  readonly canvas: string;
  readonly options: object;
  readonly window: number;
  readonly stride: string | number;
  readonly scale: number;
}

/** Same plan, canvas, options, window and quality give the same key, whatever the option order. */
export function draftKey(req: DraftKeyParts): string {
  return [req.planId, req.canvas, canonical(req.options), req.window, req.stride, req.scale].join(
    '|',
  );
}
