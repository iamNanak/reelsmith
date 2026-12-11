// The newer panels' pure rules: retake and pace cuts, auto-motion items, emoji overrides,
// word lists, brand words, the sound kit's groups and the receipt slot. No DOM here.
import type { Cut, EditPlan, TimeRange } from '@reelsmith/schema';
import type { Command, Edit } from '../commands.js';
import { nextId } from '../plan-slots.js';
import type { DirectorPlan } from './broll-state.js';

/** Seconds as the inspector writes them. */
export function secs(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

interface Attempt {
  readonly range: TimeRange;
  readonly text: string;
  readonly flaws: readonly string[];
  readonly kept: boolean;
}

export interface CutNotes {
  readonly takes: readonly { readonly reason: string; readonly attempts: readonly Attempt[] }[];
  readonly restarts: readonly {
    readonly atMs: number;
    readonly text: string;
    readonly cut?: TimeRange;
  }[];
  readonly tighten: readonly Cut[];
}

export interface Suggestion {
  readonly range: TimeRange;
  readonly text: string;
  readonly why: string;
}

/** Every dropped take and restart as a suggested cut, with its reason in plain words. */
export function suggestions(notes: CutNotes): Suggestion[] {
  const takes = notes.takes.flatMap((group) =>
    group.attempts
      .filter((a) => !a.kept)
      .map((a) => ({
        range: a.range,
        text: a.text,
        why: group.reason + (a.flaws.length === 0 ? '' : ` (this take: ${a.flaws.join(', ')})`),
      })),
  );
  const restarts = notes.restarts.flatMap((r) =>
    r.cut === undefined ? [] : [{ range: r.cut, text: r.text, why: 'started the sentence again' }],
  );
  return [...takes, ...restarts].sort((a, b) => a.range.startMs - b.range.startMs);
}

const overlaps = (a: TimeRange, b: TimeRange) => a.startMs < b.endMs && b.startMs < a.endMs;

/** The plan's cut covering most of the range, if any. */
export function cutOver(plan: EditPlan, range: TimeRange): Cut | undefined {
  return plan.cuts.find(
    (c) =>
      overlaps(c.range, range) &&
      c.range.endMs - c.range.startMs >= (range.endMs - range.startMs) * 0.5,
  );
}

export function acceptEdit(plan: EditPlan, s: Suggestion): Edit {
  const id = nextId(
    'retake',
    plan.cuts.map((c) => c.id),
  );
  return {
    commands: [{ op: 'add_cut', cut: { id, range: s.range, reason: 'retake' } }],
    description: `Cut a retake at ${secs(s.range.startMs)}`,
  };
}

export function tightenEdit(plan: EditPlan, cuts: readonly Cut[], on: boolean): Edit | undefined {
  const commands: Command[] = on
    ? cuts
        .filter((c) => cutOver(plan, c.range) === undefined)
        .map((cut) => ({ op: 'add_cut', cut: { ...cut, reason: 'dead-air' } }))
    : cuts.flatMap((c) =>
        plan.cuts.some((p) => p.id === c.id) ? [{ op: 'remove_cut', id: c.id }] : [],
      );
  if (commands.length === 0) return undefined;
  return {
    commands,
    description: on ? `Tighten ${String(commands.length)} pauses` : 'Keep the pauses',
  };
}

const isAuto = (id: string) => id.startsWith('auto-');

/** The auto pass's own items; what the user placed is never touched. */
export function autoItems(plan: EditPlan | undefined): { moves: string[]; sounds: string[] } {
  return {
    moves: (plan?.camera?.moves ?? []).filter((m) => isAuto(m.id)).map((m) => m.id),
    sounds: (plan?.audio.sfx ?? []).filter((s) => isAuto(s.id)).map((s) => s.id),
  };
}

export function removeAutoEdit(plan: EditPlan | undefined): Edit | undefined {
  const { moves, sounds } = autoItems(plan);
  const commands: Command[] = [
    ...moves.map((id) => ({ op: 'remove_camera_move', id })),
    ...sounds.map((id) => ({ op: 'remove_sfx', id })),
  ];
  return commands.length === 0 ? undefined : { commands, description: 'Remove auto moves' };
}

type Override = { readonly word: number; readonly emoji: string | null };

/** Puts or replaces the override for one word. */
export function withOverride(list: readonly Override[], next: Override): Override[] {
  return [...list.filter((o) => o.word !== next.word), next].sort((a, b) => a.word - b.word);
}

export interface Term {
  readonly term: string;
  readonly soundsLike?: readonly string[];
}

/** "act*, darn  heck" → ["act*", "darn", "heck"]: one word each, as the tool wants. */
export function wordList(text: string): string[] {
  return text
    .split(/[\s,]+/u)
    .map((w) => w.trim())
    .filter((w) => w !== '')
    .slice(0, 100);
}

/** A brand word from the form: the name, plus what the transcript writes instead (comma list). */
export function termOf(name: string, heardAs: string): Term | undefined {
  const term = name.trim();
  if (term === '') return undefined;
  const heard = heardAs
    .split(',')
    .map((w) => w.trim())
    .filter((w) => w !== '');
  return heard.length === 0 ? { term } : { term, soundsLike: heard.slice(0, 5) };
}

/** Kit sounds (old alias ids left out), grouped by category in first-seen order. */
export function kitCategories(
  sounds: readonly { readonly category?: string; readonly aliasOf?: string }[],
): string[] {
  const seen: string[] = [];
  for (const s of sounds) {
    const c = s.category;
    if (c !== undefined && s.aliasOf === undefined && !seen.includes(c)) seen.push(c);
  }
  return seen;
}

export function levelWords(gainDb: number): string {
  if (gainDb >= -3) return 'loud';
  if (gainDb >= -8) return 'normal';
  if (gainDb >= -16) return 'soft';
  return 'barely there';
}

/** "1a. Bronze mask (openverse:…)" → the id in the brackets. */
export function idInLabel(label: string): string {
  return /\(([^()]+)\)\s*$/u.exec(label)?.[1] ?? '';
}

/** The director beat (or alternative) that can carry a receipt, near the selection if any. */
export function receiptSlot(
  plan: DirectorPlan,
  near: number | undefined,
): { id: string; alt?: number } | undefined {
  const slots = plan.beats.flatMap((b) => {
    const own: { id: string; alt?: number; at: number; end: number }[] =
      b.idea?.route === 'receipt' ? [{ id: b.id, at: b.startWord, end: b.endWord }] : [];
    const alt = (b.alternatives ?? []).findIndex((a) => a.route === 'receipt');
    return alt < 0 ? own : [...own, { id: b.id, alt: alt + 1, at: b.startWord, end: b.endWord }];
  });
  const hit = near === undefined ? undefined : slots.find((s) => near >= s.at && near <= s.end);
  const slot = hit ?? slots[0];
  if (slot === undefined) return undefined;
  return slot.alt === undefined ? { id: slot.id } : { id: slot.id, alt: slot.alt };
}
