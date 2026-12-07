import { normalizeWord } from '../domain/spoken-numbers.js';
import type { FoundMoment } from '../domain/visual-moment.js';
import { resolvePlace } from '../layout/places.js';

interface NamedPlace {
  readonly name: string;
  readonly start: number;
  readonly end: number;
}

const LONGEST_NAME = 4;

/** Place names start with a capital in the transcript, so "tell us" is not the US. */
function capitalised(raw: string): boolean {
  const first = raw
    .trim()
    .replace(/^["'“‘(]+/u, '')
    .charAt(0);
  return first !== '' && first === first.toUpperCase() && first !== first.toLowerCase();
}

function placeAt(raw: readonly string[], at: number): NamedPlace | undefined {
  if (!capitalised(raw[at] ?? '')) return undefined;
  for (let length = LONGEST_NAME; length >= 1; length--) {
    const words = raw.slice(at, at + length);
    if (words.length < length) continue;
    const place = resolvePlace(words.map(normalizeWord).join(' '));
    if (place !== undefined) return { name: place.name, start: at, end: at + length - 1 };
  }
  return undefined;
}

function namedPlaces(raw: readonly string[]): NamedPlace[] {
  const found: NamedPlace[] = [];
  let k = 0;
  while (k < raw.length) {
    const place = placeAt(raw, k);
    if (place !== undefined) found.push(place);
    k = place === undefined ? k + 1 : place.end + 1;
  }
  return found;
}

function groups(places: readonly NamedPlace[]): NamedPlace[][] {
  const result: NamedPlace[][] = [];
  for (const place of places) {
    const group = result.at(-1);
    const last = group?.at(-1);
    if (group !== undefined && last !== undefined && place.start - last.end <= 10)
      group.push(place);
    else result.push([place]);
  }
  return result;
}

function isRoute(words: readonly string[], group: readonly NamedPlace[]): boolean {
  const [first, second] = group;
  if (first === undefined || second === undefined) return false;
  const before = words.slice(Math.max(0, first.start - 2), first.start);
  return before.includes('from') && words.slice(first.end + 1, second.start).includes('to');
}

function groupMoment(words: readonly string[], group: readonly NamedPlace[]): FoundMoment {
  const first = group[0]?.start ?? 0;
  const end = group.at(-1)?.end ?? first;
  const names = [...new Set(group.slice(0, 5).map((p) => p.name))];
  const base = { template: 'map-highlight', end, places: names };
  if (!isRoute(words, group)) {
    return { ...base, kind: 'place', start: first, reason: `places named: ${names.join(', ')}` };
  }
  const reason = `a trip from ${names[0] ?? ''} to ${names[1] ?? ''}`;
  return { ...base, kind: 'route', start: words.lastIndexOf('from', first), reason };
}

/** Countries and major cities named close together; "from A to B" becomes a route. */
export function placeMoments(raw: readonly string[], words: readonly string[]): FoundMoment[] {
  return groups(namedPlaces(raw)).map((group) => groupMoment(words, group));
}
