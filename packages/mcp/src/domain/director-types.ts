/** Where a beat's picture comes from. `generate` is never chosen: paid AI B-roll is off. */
export type BrollRoute =
  'own-graphic' | 'entity' | 'receipt' | 'user-folder' | 'stock' | 'generate';

export const BROLL_ROUTES: readonly BrollRoute[] = [
  'own-graphic',
  'entity',
  'receipt',
  'user-folder',
  'stock',
  'generate',
];

/**
 * What the viewer sees during a line: the speaker alone, a small graphic beside them, the top
 * half (split, speaker below), a full-frame cover that hides them while the voice goes on, or
 * (documentary) a stage: the speaker cut out on plain white, any card above them.
 */
type Treatment = 'speaker' | 'overlay' | 'split' | 'cover' | 'stage';

/** Where the speaker stands on a stage (the plan's `stages[].speaker`). */
export interface StagePlace {
  readonly position: 'center' | 'right' | 'left';
  readonly scale: number;
}

/**
 * When a graphic's information lands: structure leads its words (the visual enters 200 ms,
 * six frames at 30 fps, before them), a key fact settles on its spoken word, a punchline
 * waits for the word that reveals it.
 */
type TimingKind = 'lead' | 'sync' | 'reveal';

interface BeatTiming {
  readonly kind: TimingKind;
  /** Transcript index of the word it syncs to or waits for. */
  readonly word?: number;
  readonly note: string;
}

/** One way to show a line, before the director picks among them. */
export interface BeatIdea {
  readonly route: BrollRoute;
  readonly treatment: Exclude<Treatment, 'speaker'>;
  /** The viz template and layout, for graphics and pictures. */
  readonly template: string;
  readonly layout: 'full-screen' | 'lower-plate' | 'split' | 'behind-speaker';
  /** A B-roll layout of the user's pictures instead of a viz visual (`template` names it). */
  readonly broll?: { readonly layout: 'split-top' | 'sequence'; readonly pictures: number };
  /** Transcript word indexes the visual is anchored to. */
  readonly startWord: number;
  readonly endWord: number;
  /** Slot data taken only from the speaker's own words; absent when the agent must fill it. */
  readonly data?: Readonly<Record<string, unknown>>;
  /** What is still missing before the beat can be placed (data, a URL, a picture). */
  readonly needs?: string;
  /** Search words for pictures and receipts. */
  readonly query?: string;
  /** What is on screen, in plain words. */
  readonly onScreen: string;
  readonly why: string;
  readonly timing: BeatTiming;
  /** Higher is a better fit for the line. */
  readonly score: number;
}

/** A line with the director's choice: an idea, or the speaker with the reason. */
export interface DirectorBeat {
  readonly id: string;
  readonly startWord: number;
  readonly endWord: number;
  readonly startMs: number;
  readonly endMs: number;
  readonly text: string;
  readonly treatment: Treatment;
  /** The chosen idea; absent for the speaker. */
  readonly idea?: BeatIdea;
  /** Why the speaker, or why this idea. */
  readonly why: string;
  /** Stage beats: where the speaker stands. */
  readonly stage?: StagePlace;
  /** Other ways to show the line, for the agent to swap in (`alt` in source_broll). */
  readonly alternatives?: readonly BeatIdea[];
}
