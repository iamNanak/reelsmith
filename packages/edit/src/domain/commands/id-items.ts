import { err, ok, type PlanIssue, type Result } from '@reelsmith/schema';
import { itemNotFound } from '../edit-issues.js';

interface Identified {
  readonly id: string;
}

/** A list of id-addressed plan items (cuts, visuals, camera moves, sound effects). */
export interface ItemList<T extends Identified> {
  readonly items: readonly T[];
  /** Where the list lives in the plan, e.g. `camera.moves`. */
  readonly path: string;
  /** One item in plain words, e.g. `camera move`. */
  readonly noun: string;
}

function indexOf<T extends Identified>(list: ItemList<T>, id: string): Result<number, PlanIssue[]> {
  const index = list.items.findIndex((item) => item.id === id);
  if (index >= 0) {
    return ok(index);
  }
  const known = list.items.map((item) => item.id);
  return err([itemNotFound({ path: list.path, noun: list.noun, id, known })]);
}

/** The list without the item `id`, or ITEM_NOT_FOUND. */
export function withoutItem<T extends Identified>(
  list: ItemList<T>,
  id: string,
): Result<T[], PlanIssue[]> {
  const index = indexOf(list, id);
  return index.ok ? ok(list.items.filter((_, i) => i !== index.value)) : index;
}

/** The list with the item `id` replaced by `change(item)`, in place, or ITEM_NOT_FOUND. */
export function withChangedItem<T extends Identified>(
  list: ItemList<T>,
  edit: { readonly id: string; readonly change: (item: T) => T },
): Result<T[], PlanIssue[]> {
  const index = indexOf(list, edit.id);
  if (!index.ok) {
    return index;
  }
  return ok(list.items.map((item, i) => (i === index.value ? edit.change(item) : item)));
}

interface Timed {
  readonly range: { readonly startMs: number };
}

/** Items sorted by range start; stable, so equal starts keep their order. */
export function sortByStart<T extends Timed>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.range.startMs - b.range.startMs);
}

/** An empty optional list is dropped, so the plan does not keep `[]` around. */
export function undefinedIfEmpty<T>(items: readonly T[]): T[] | undefined {
  return items.length === 0 ? undefined : [...items];
}

export function formatRange(range: { readonly startMs: number; readonly endMs: number }): string {
  return `${String(range.startMs)}–${String(range.endMs)} ms`;
}
