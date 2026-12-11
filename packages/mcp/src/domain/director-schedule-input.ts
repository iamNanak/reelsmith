import type { Cadence } from './director-cadence.js';
import type { DirectorLine } from './director-lines.js';
import type { BeatIdea } from './director-types.js';

/** What the director schedules beats from. */
export interface ScheduleInput {
  readonly lines: readonly DirectorLine[];
  /** Ideas per line id, best first. */
  readonly ideas: ReadonlyMap<string, readonly BeatIdea[]>;
  /** Output start and end of a transcript word; undefined for cut words. */
  readonly wordAt: (i: number) => { readonly startMs: number; readonly endMs: number } | undefined;
  readonly durationMs: number;
  readonly cadence: Cadence;
  /** Featured cue words, which a split or an overlay (it may become a split) would hide. */
  readonly cues?: readonly { readonly startWord: number; readonly endWord: number }[];
  /** Word ranges the plan already shows something on (documentary keeps them plain). */
  readonly avoid?: readonly { readonly startWord: number; readonly endWord: number }[];
}
