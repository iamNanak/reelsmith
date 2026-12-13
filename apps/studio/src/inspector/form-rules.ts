// Pure rules of the inspector forms: which choices to list, what to keep across a redraw, when
// a button may run. No DOM here, so they are tested on their own.

interface Choice {
  readonly value: string;
  readonly label: string;
}

const NEUTRAL = 'neutral';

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
