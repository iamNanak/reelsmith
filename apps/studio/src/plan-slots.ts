// Typed reads of the style slots the studio edits (style.slots is `unknown` in the schema).
import type { EditPlan } from '@reelsmith/schema';

export interface Anchor {
  readonly startWord: number;
  readonly endWord: number;
}

export interface FeaturedEntry {
  readonly id: string;
  readonly anchor: Anchor;
  readonly text?: string;
}

export interface HookSlot {
  readonly text: string;
  readonly preset?: string;
  readonly palette?: string;
  readonly position?: string;
  readonly untilWord?: number;
  readonly captions?: 'hide' | 'show';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAnchor(value: unknown): value is Anchor {
  return (
    isRecord(value) &&
    typeof value['startWord'] === 'number' &&
    typeof value['endWord'] === 'number'
  );
}

export function featuredOf(plan: EditPlan): FeaturedEntry[] {
  const raw = plan.style.slots['featured'];
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (entry): entry is FeaturedEntry =>
      isRecord(entry) && typeof entry['id'] === 'string' && isAnchor(entry['anchor']),
  );
}

export function hookOf(plan: EditPlan): HookSlot | undefined {
  const raw = plan.style.slots['hook'];
  return isRecord(raw) && typeof raw['text'] === 'string'
    ? (raw as unknown as HookSlot)
    : undefined;
}

/** A fresh id like `cut-3` that no existing id uses. */
export function nextId(prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  for (let n = 1; ; n++) {
    const id = `${prefix}-${String(n)}`;
    if (!used.has(id)) return id;
  }
}
