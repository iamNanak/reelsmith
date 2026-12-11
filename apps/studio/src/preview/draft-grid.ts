// The fixed 6 s grid drafts are made on: which windows the playhead needs, and a cache key per window.

export const WINDOW_MS = 6000;

export function windowOf(ms: number): number {
  return Math.floor(ms / WINDOW_MS);
}

/** The start and end of one window, cut short at the end of the reel; undefined past the end. */
export function windowRange(
  index: number,
  durationMs: number,
): { startMs: number; endMs: number } | undefined {
  const startMs = index * WINDOW_MS;
  if (!Number.isInteger(index) || index < 0 || startMs >= durationMs) return undefined;
  return { startMs, endMs: Math.min(startMs + WINDOW_MS, durationMs) };
}

export interface WantedRequest {
  readonly playheadMs: number;
  readonly durationMs: number;
  readonly playing: boolean;
  readonly rate: number;
}

/** The playhead's window first, then the ones ahead: one when paused, about 2 s of play per rate step. */
export function wantedWindows(req: WantedRequest): number[] {
  const first = windowOf(req.playheadMs);
  const ahead = req.playing ? Math.ceil(2 * req.rate) : 1;
  const wanted: number[] = [];
  for (let w = first; w <= first + ahead; w += 1) {
    if (windowRange(w, req.durationMs) !== undefined) wanted.push(w);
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
