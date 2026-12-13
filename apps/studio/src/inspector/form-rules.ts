// Pure rules of the inspector forms: which choices to list, what to keep across a redraw, when
// a button may run. No DOM here, so they are tested on their own.
import type { EditPlan } from '@reelsmith/schema';
import type { RenderState } from '../store.js';

/** The Music form as it shows: each control's value as text. */
export interface MusicValues {
  readonly trackId: string;
  readonly gainDb: string;
  readonly duckDb: string;
  readonly fit: string;
  readonly fadeOutMs: string;
}

/** Picks made in the Music form and not saved yet. */
export type MusicDraft = Partial<Record<keyof MusicValues, string>>;

const MUSIC_DEFAULTS = { trackId: '', gainDb: -6, duckDb: 12, fit: 'loop', fadeOutMs: 1500 };

/** What the Music form shows:unsaved picks first, then the plan's music, then the defaults. */
export function musicValues(plan: EditPlan | undefined, draft: MusicDraft): MusicValues {
  const m = { ...MUSIC_DEFAULTS, ...plan?.audio.music };
  const saved = {
    trackId: m.trackId,
    gainDb: String(m.gainDb),
    duckDb: String(m.duckDb),
    fit: m.fit,
    fadeOutMs: String(m.fadeOutMs),
  };
  return { ...saved, ...draft };
}

interface Choice {
  readonly value: string;
  readonly label: string;
}

const NEUTRAL = 'neutral';

/** The message for a field left empty (only spaces counts as empty); undefined when filled. */
export function blankMessage(value: string, message: string): string | undefined {
  return value.trim() === '' ? message : undefined;
}

/** True once a render of this edit is done: subtitles and stills come from that render. */
export function renderReady(
  render: Pick<RenderState, 'status' | 'jobId' | 'planId'>,
  planId: string | undefined,
): boolean {
  return (
    render.status === 'done' &&
    render.jobId !== undefined &&
    planId !== undefined &&
    render.planId === planId
  );
}

/**
 * What is wrong with a visual's data text, in a sentence; undefined when it is a JSON object.
 * The parser's own reason is added when it is short enough to read.
 */
export function dataProblem(text: string, maxReason = 90): string | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text) as unknown;
  } catch (error) {
    const reason = error instanceof Error ? error.message.replace(/\.$/, '') : '';
    return reason === '' || reason.length > maxReason
      ? 'Data is not valid JSON.'
      : `Data is not valid JSON: ${reason}.`;
  }
  const isObject = typeof value === 'object' && value !== null && !Array.isArray(value);
  return isObject ? undefined : 'Data must be a JSON object, like {"value": 42}.';
}

/** Where the inspector scrolls after a redraw: the same tab stays put, a new tab starts at 0. */
export function scrollAfter(req: {
  from: string | undefined;
  to: string;
  scrollTop: number;
}): number {
  return req.from === req.to ? req.scrollTop : 0;
}

/**
 * LUT choices. The base look lists "neutral (no look)" once, first, even when the catalogue has
 * its own neutral; span looks skip neutral, and their default is the first LUT they list.
 */
export function lutChoices(luts: readonly { id: string; title: string }[]): {
  base: Choice[];
  span: Choice[];
  spanDefault: string | undefined;
} {
  const span = luts
    .filter((l) => l.id !== NEUTRAL)
    .map((l) => ({ value: l.id, label: l.title === '' ? l.id : `${l.id} — ${l.title}` }));
  return {
    base: [{ value: NEUTRAL, label: 'neutral (no look)' }, ...span],
    span,
    spanDefault: span[0]?.value,
  };
}
