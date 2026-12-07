import { readNumber, type SpokenNumber } from './spoken-numbers.js';
import type { FoundMoment } from './visual-moment.js';

/** A number and where it sits in the word list (array positions, end inclusive). */
export interface PlacedNumber extends SpokenNumber {
  readonly at: number;
  readonly end: number;
}

const LIST_NOUNS = new Set([
  'steps',
  'tips',
  'ways',
  'things',
  'rules',
  'reasons',
  'mistakes',
  'habits',
  'lessons',
  'ideas',
  'hacks',
  'secrets',
  'tools',
  'signs',
  'stages',
  'phases',
  'questions',
  'apps',
  'books',
  'tricks',
  'strategies',
  'principles',
  'parts',
  'pillars',
  'keys',
  'points',
]);
const LIST_FILLERS = new Set([
  'simple',
  'easy',
  'quick',
  'key',
  'big',
  'main',
  'little',
  'small',
  'proven',
  'best',
]);
const COMPARISON_CUES = new Set([
  'vs',
  'versus',
  'compared',
  'than',
  'while',
  'whereas',
  'but',
  'against',
]);
const MULTIPLY_WORDS: Readonly<Record<string, number>> = { doubled: 2, tripled: 3, quadrupled: 4 };
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];

/** Every number in the words, left to right, multi-word numbers read as one. */
export function scanNumbers(words: readonly string[]): PlacedNumber[] {
  const found: PlacedNumber[] = [];
  let k = 0;
  while (k < words.length) {
    const number = readNumber(words, k);
    if (number === undefined) {
      k++;
    } else {
      found.push({ ...number, at: k, end: k + number.length - 1 });
      k += number.length;
    }
  }
  return found;
}

/** A plain whole number from 2 to 10: the size of a list. */
function isListCount(n: PlacedNumber): boolean {
  const small = Number.isInteger(n.value) && n.value >= 2 && n.value <= 10;
  return small && !n.percent && !n.currency && !n.year;
}

/** "three steps", "5 simple tips": a small count followed by a list noun. */
export function stepsByCount(
  words: readonly string[],
  numbers: readonly PlacedNumber[],
): FoundMoment[] {
  return numbers.flatMap((n): FoundMoment[] => {
    if (!isListCount(n)) return [];
    let k = n.end + 1;
    while (LIST_FILLERS.has(words[k] ?? '')) k++;
    if (!LIST_NOUNS.has(words[k] ?? '')) return [];
    const reason = `"${String(n.value)} ${words[k] ?? ''}": a numbered list`;
    return [
      { kind: 'steps', template: 'steps-list', start: n.at, end: k, reason, numbers: [n.value] },
    ];
  });
}

/** "First … second … third": ordinals in order mark a list. */
export function stepsByOrdinals(words: readonly string[]): FoundMoment[] {
  const positions: number[] = [];
  let from = 0;
  for (const ordinal of ORDINALS) {
    const at = words.indexOf(ordinal, from);
    if (at < 0 || (positions.length > 0 && at - (positions.at(-1) ?? 0) > 60)) break;
    positions.push(at);
    from = at + 1;
  }
  if (positions.length < 2) return [];
  const start = positions[0] ?? 0;
  const end = positions.at(-1) ?? start;
  const reason = `ordinals "${ORDINALS.slice(0, positions.length).join(', ')}" introduce ${String(positions.length)} steps`;
  return [{ kind: 'steps', template: 'steps-list', start, end, reason }];
}

/** Two or more years close together: a timeline. */
export function yearRuns(numbers: readonly PlacedNumber[]): FoundMoment[] {
  const years = numbers.filter((n) => n.year);
  const runs: PlacedNumber[][] = [];
  for (const year of years) {
    const run = runs.at(-1);
    const last = run?.at(-1);
    if (run !== undefined && last !== undefined && year.at - last.end <= 15) run.push(year);
    else runs.push([year]);
  }
  return runs
    .filter((run) => run.length >= 2)
    .map((run) => ({
      kind: 'years' as const,
      template: 'timeline',
      start: run[0]?.at ?? 0,
      end: run.at(-1)?.end ?? 0,
      reason: `${String(run.length)} years mentioned together`,
      numbers: run.map((n) => n.value),
    }));
}

/** "from 40 hours to 5", "went from $10 to $50": a before and an after. */
export function fromTo(words: readonly string[], numbers: readonly PlacedNumber[]): FoundMoment[] {
  return numbers.flatMap((a, index): FoundMoment[] => {
    const b = numbers[index + 1];
    if (b === undefined || a.year || b.year || words[a.at - 1] !== 'from') return [];
    const gap = words.slice(a.end + 1, b.at);
    if (!gap.includes('to') || gap.length > 4) return [];
    const reason = 'a change "from … to …" between two numbers';
    return [
      {
        kind: 'change',
        template: 'before-after',
        start: a.at - 1,
        end: b.end,
        reason,
        numbers: [a.value, b.value],
      },
    ];
  });
}

function clusters(numbers: readonly PlacedNumber[]): PlacedNumber[][] {
  const groups: PlacedNumber[][] = [];
  for (const n of numbers.filter((x) => !x.year)) {
    const group = groups.at(-1);
    const last = group?.at(-1);
    if (group !== undefined && last !== undefined && n.at - last.end <= 10) group.push(n);
    else groups.push([n]);
  }
  return groups;
}

/** Several numbers close together with a comparison word ("vs", "than"), or three and more. */
export function comparisons(
  words: readonly string[],
  numbers: readonly PlacedNumber[],
): FoundMoment[] {
  return clusters(numbers).flatMap((group): FoundMoment[] => {
    const start = group[0]?.at ?? 0;
    const end = group.at(-1)?.end ?? 0;
    const cue = words.slice(start, end + 1).some((w) => COMPARISON_CUES.has(w));
    if (group.length < 2 || (!cue && group.length < 3) || group.length > 5) return [];
    const reason = cue
      ? 'numbers compared with each other'
      : `${String(group.length)} numbers in a row`;
    return [
      {
        kind: 'comparison',
        template: 'comparison-bars',
        start,
        end,
        reason,
        numbers: group.map((n) => n.value),
      },
    ];
  });
}

/** Single numbers worth showing: percentages, multipliers and big or money amounts. */
export function singleNumbers(
  words: readonly string[],
  numbers: readonly PlacedNumber[],
): FoundMoment[] {
  const found: FoundMoment[] = numbers.flatMap((n): FoundMoment[] => {
    const base = { start: n.at, end: n.end, numbers: [n.value] };
    if (n.percent) {
      const template = n.value <= 100 ? 'progress-ring' : 'stat-counter';
      return [{ ...base, kind: 'percent', template, reason: 'a percentage' }];
    }
    if (n.multiplier)
      return [
        { ...base, kind: 'multiplier', template: 'stat-counter', reason: 'a multiple ("3x")' },
      ];
    if (n.year || (!n.currency && n.value < 100)) return [];
    return [
      {
        ...base,
        kind: 'number',
        template: 'stat-counter',
        reason: n.currency ? 'an amount of money' : 'a big number',
      },
    ];
  });
  words.forEach((word, k) => {
    const times = MULTIPLY_WORDS[word];
    if (times !== undefined) {
      found.push({
        kind: 'multiplier',
        template: 'stat-counter',
        start: k,
        end: k,
        reason: `"${word}"`,
        numbers: [times],
      });
    }
  });
  return found;
}
