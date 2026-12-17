import type { BarRaceData } from './slots.schema.js';

export interface RaceState {
  /** One value per item, in items order. */
  readonly values: number[];
  /** One rank per item (0 = leader); fractional while a bar overtakes. */
  readonly ranks: number[];
  /** Label of the frame nearest the position. */
  readonly frameLabel: string;
}

function cubicOut(t: number): number {
  return 1 - (1 - t) ** 3;
}

/** Rank of each item in one frame: value descending, ties keep items order. */
function frameRanks(values: readonly number[]): number[] {
  const order = values
    .map((value, index) => ({ value, index }))
    .sort((a, b) => b.value - a.value || a.index - b.index);
  const ranks = new Array<number>(values.length).fill(0);
  order.forEach((entry, rank) => {
    ranks[entry.index] = rank;
  });
  return ranks;
}

/**
 * The race at `position` (0 … frames − 1). Values move linearly between the two neighbouring
 * frames; each rank moves from its old place to its new one with a cubic-out ease, so an
 * overtake slides instead of jumping.
 */
export function raceState(data: BarRaceData, position: number): RaceState {
  const last = data.frames.length - 1;
  const p = Math.min(last, Math.max(0, position));
  const lo = Math.floor(p);
  const hi = Math.ceil(p);
  const fraction = p - lo;
  const from = data.frames[lo]?.values ?? [];
  const to = data.frames[hi]?.values ?? from;
  const values = from.map((a, i) => a + ((to[i] ?? a) - a) * fraction);
  const ranksFrom = frameRanks(from);
  const ranksTo = frameRanks(to);
  const eased = cubicOut(fraction);
  const ranks = ranksFrom.map((a, i) => a + ((ranksTo[i] ?? a) - a) * eased);
  const frameLabel = data.frames[Math.round(p)]?.label ?? '';
  return { values, ranks, frameLabel };
}
