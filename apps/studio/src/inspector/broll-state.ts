// What the B-roll director panel remembers between draws: the director's table, the user's
// approve/skip per beat, what source_broll found, the picked pictures and the last check.
import type { LabelledImage } from '../feature-api.js';

export interface Idea {
  readonly route: string;
  readonly treatment: string;
  readonly template: string;
  readonly layout: string;
  readonly startWord: number;
  readonly endWord: number;
  readonly needs?: string;
  readonly query?: string;
  readonly onScreen: string;
  readonly why: string;
}

export interface Beat {
  readonly id: string;
  readonly startWord: number;
  readonly endWord: number;
  readonly startMs: number;
  readonly endMs: number;
  readonly text: string;
  readonly treatment: string;
  readonly idea?: Idea;
  readonly why: string;
  readonly alternatives?: readonly Idea[];
}

export interface PlannedStage {
  readonly id: string;
  readonly anchor: { readonly startWord: number; readonly endWord: number };
  readonly speaker?: { readonly position: string; readonly scale: number };
}

export interface DirectorPlan {
  readonly planBrollId: string;
  readonly beats: readonly Beat[];
  /** Documentary only: the stages plan_broll asks to add, one per stage beat. */
  readonly stages?: readonly PlannedStage[];
  readonly issues: readonly { readonly message: string }[];
}

export interface Receipt {
  readonly source?: string;
  readonly author?: string;
  readonly text?: string;
  readonly publishedAt?: string;
  readonly url?: string;
  readonly messages?: readonly { readonly author?: string; readonly text: string }[];
}

export interface SourcedBeat {
  readonly id: string;
  readonly route: string;
  readonly status: 'ready' | 'pick' | 'needs' | 'failed' | 'off';
  readonly message?: string;
  readonly receipt?: Receipt;
  readonly candidates?: readonly { id: string; title: string; licence: string; creator?: string }[];
}

export interface Sourced {
  readonly beats: readonly SourcedBeat[];
  readonly commands: readonly ({ op: string } & Record<string, unknown>)[];
  readonly picks: readonly { id: string; startWord: number; endWord: number; layout: string }[];
  readonly images: readonly LabelledImage[];
}

export interface CheckResult {
  readonly issues: readonly { readonly severity: string; readonly message: string }[];
  readonly scenes: readonly { fromMs: number; toMs: number; kind: string; label: string }[];
  readonly images: readonly LabelledImage[];
  readonly forPlan: string;
}

export type Cadence = 'calm' | 'reel' | 'dense' | 'documentary';

export interface DirectorState {
  analysisId?: string;
  cadence: Cadence;
  plan?: DirectorPlan;
  decision: Map<string, 'approve' | 'skip'>;
  urls: Map<string, string>;
  chats: Map<string, string>;
  sourced?: Sourced;
  chosen: Map<string, string>;
  placed: string[];
  check?: CheckResult;
}

const state: DirectorState = {
  cadence: 'reel',
  decision: new Map(),
  urls: new Map(),
  chats: new Map(),
  chosen: new Map(),
  placed: [],
};

/** The panel's state for this clip; a new clip starts it over. */
export function directorFor(analysisId: string): DirectorState {
  if (state.analysisId !== analysisId) {
    state.analysisId = analysisId;
    resetDirector(state);
  }
  return state;
}

export function resetDirector(s: DirectorState): void {
  delete s.plan;
  delete s.sourced;
  delete s.check;
  s.decision.clear();
  s.urls.clear();
  s.chats.clear();
  s.chosen.clear();
  s.placed = [];
}

/** Beats with something to show start approved; the speaker's lines cannot be approved. */
export function defaultDecisions(plan: DirectorPlan): Map<string, 'approve' | 'skip'> {
  return new Map(
    plan.beats
      .filter((b) => b.idea !== undefined)
      .map((b) => [b.id, b.idea?.needs === undefined ? 'approve' : 'skip'] as const),
  );
}

/** The add_stage commands for the stages whose beat is not skipped (plain stages always go). */
export function stageCommands(s: DirectorState): { op: 'add_stage'; stage: PlannedStage }[] {
  return (s.plan?.stages ?? [])
    .filter((stage) => s.decision.get(stage.id.replace(/^stage-/u, '')) !== 'skip')
    .map((stage) => ({ op: 'add_stage', stage }));
}

/** "b4a. openverse:123" → { beat: "b4", id: "openverse:123" }. */
export function parseSourceLabel(label: string): { beat: string; id: string } | undefined {
  const match = /^(b\d+)[a-e]\. (.+)$/u.exec(label.trim());
  return match === null ? undefined : { beat: match[1] ?? '', id: match[2] ?? '' };
}

/** A chat pasted as "Name: text" lines (a line without a name is the text alone). */
export function parseChat(text: string): { author?: string; text: string }[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .slice(0, 4)
    .map((line) => {
      const match = /^([^:]{1,30}):\s*(.+)$/u.exec(line);
      const said = (match?.[2] ?? line).slice(0, 300);
      return match?.[1] === undefined ? { text: said } : { author: match[1].trim(), text: said };
    });
}

/** What source_broll needs per approved beat: its id plus the link or chat for receipts. */
export function approvals(s: DirectorState): Record<string, unknown>[] {
  const plan = s.plan;
  if (plan === undefined) return [];
  return plan.beats
    .filter((b) => s.decision.get(b.id) === 'approve')
    .map((b) => {
      const url = s.urls.get(b.id)?.trim();
      const chat = parseChat(s.chats.get(b.id) ?? '');
      return {
        id: b.id,
        ...(url === undefined || url === '' ? {} : { url }),
        ...(chat.length === 0 ? {} : { chat: { messages: chat } }),
      };
    });
}

/** The picks to fetch: source_broll's first candidates, with the user's choice swapped in. */
export function chosenPicks(s: DirectorState): Sourced['picks'] {
  const sourced = s.sourced;
  if (sourced === undefined) return [];
  return sourced.picks.map((p) => {
    const beat = sourced.beats.find((b) => b.candidates?.some((c) => c.id === p.id));
    const chosen = beat === undefined ? undefined : s.chosen.get(beat.id);
    return chosen === undefined ? p : { ...p, id: chosen };
  });
}
