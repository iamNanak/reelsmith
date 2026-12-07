import {
  comparisons,
  fromTo,
  scanNumbers,
  singleNumbers,
  stepsByCount,
  stepsByOrdinals,
  yearRuns,
} from '../domain/number-moments.js';
import { normalizeWord } from '../domain/spoken-numbers.js';
import { resolveOverlaps, type FoundMoment, type VisualMoment } from '../domain/visual-moment.js';
import { placeMoments } from './place-moments.js';

/** The part of a transcript word this needs (TranscriptWord and TimelineWord both fit). */
export interface MomentWord {
  readonly i: number;
  readonly text: string;
  readonly filler?: boolean;
}

function toMoment(found: FoundMoment, words: readonly MomentWord[]): VisualMoment {
  const span = words.slice(found.start, found.end + 1);
  return {
    startWord: span[0]?.i ?? 0,
    endWord: span.at(-1)?.i ?? 0,
    kind: found.kind,
    template: found.template,
    text: span.map((w) => w.text.trim()).join(' '),
    reason: found.reason,
    ...(found.numbers === undefined ? {} : { numbers: found.numbers }),
    ...(found.places === undefined ? {} : { places: found.places }),
  };
}

/**
 * Candidate spans for visuals in a transcript: numbered lists ("three steps", "first … second"),
 * years together (timeline), "from X to Y" changes, compared numbers, percentages, multiples,
 * big or money amounts, and places (with "from A to B" as a route). Plain heuristics, no ML;
 * where spans overlap the most specific wins. The agent picks which to use and fills the data
 * from the words, never guessing numbers.
 */
export function findVisualMoments(transcript: readonly MomentWord[]): VisualMoment[] {
  const words = transcript.filter((w) => w.filler !== true);
  const raw = words.map((w) => w.text);
  const normal = raw.map(normalizeWord);
  const numbers = scanNumbers(normal);
  const found = [
    ...stepsByCount(normal, numbers),
    ...stepsByOrdinals(normal),
    ...yearRuns(numbers),
    ...fromTo(normal, numbers),
    ...comparisons(normal, numbers),
    ...singleNumbers(normal, numbers),
    ...placeMoments(raw, normal),
  ];
  return resolveOverlaps(found).map((moment) => toMoment(moment, words));
}
