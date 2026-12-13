// Pure rules of the inspector forms: which choices to list, what to keep across a redraw, when
// a button may run. No DOM here, so they are tested on their own.

interface Choice {
  readonly value: string;
  readonly label: string;
}

const NEUTRAL = 'neutral';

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
