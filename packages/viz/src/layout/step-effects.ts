import { activeSteps } from '../domain/steps.js';
import type { VisualAction } from '../domain/steps-slot.js';
import type { FrameContext } from '../domain/template.js';

/** Opacity of a dimmed item: everything but the focus, and a loser. */
export const DIM_OPACITY = 0.35;

/** How one target of a board looks on this frame, after every action reached so far. */
export interface TargetState {
  /** Reveal progress 0..1: 0 while waiting, eased to 1 over itemInMs; 1 without a reveal. */
  readonly shown: number;
  /** The target has its own `reveal` whose word is not reached yet (draw "?" or nothing). */
  readonly waiting: boolean;
  /** The text the latest reached `reveal` with `text` set; absent means the data's own. */
  readonly text?: string;
  /** Progress 0..1 of the reveal that set `text` (to cross-fade a replaced value). */
  readonly textIn?: number;
  /** Opacity factor: 1, or eased down to DIM_OPACITY (outside the focus, or a loser). */
  readonly dim: number;
  /** `win` or `lose` colouring, eased in by `progress`; absent once a `title` cleared it. */
  readonly tone?: { readonly token: 'win' | 'lose'; readonly progress: number };
}

/** A board's state on one frame, folded from its `data.actions` (Decisions 2 and 3). */
export interface BoardState {
  /** The visual has at least one action. */
  readonly has: boolean;
  /** The visual has at least one targeted `reveal`: it replaces a template's own build-in. */
  readonly anyReveal: boolean;
  /** The latest reached `title` text, eased in by `progress`. */
  readonly title?: { readonly text: string; readonly progress: number };
  /** The latest reached `pill` text, eased in by `progress`. */
  readonly pill?: { readonly text: string; readonly progress: number };
  readonly target: (id: string) => TargetState;
}

type Dim = (id: string) => number;
type Tone = NonNullable<TargetState['tone']>;
interface Revealed {
  readonly progress: number;
  readonly text?: string;
  readonly textIn?: number;
}
interface Fold {
  dim: Dim;
  readonly tones: Map<string, Tone>;
  readonly reveals: Map<string, Revealed>;
  title?: BoardState['title'];
  pill?: BoardState['pill'];
}
type Apply = (fold: Fold, step: VisualAction, progress: number) => void;

const lerp = (from: number, to: number, t: number): number => from + (to - from) * t;

/** Focus moves the dimming: its target eases to 1, every other id to DIM_OPACITY. */
const focus: Apply = (fold, step, progress) => {
  const { target } = step;
  if (target === undefined) return;
  const before = fold.dim;
  fold.dim = (id) => lerp(before(id), id === target ? 1 : DIM_OPACITY, progress);
};

/** Title replaces the title text and eases focus, win and lose away. */
const title: Apply = (fold, step, progress) => {
  if (step.text !== undefined) fold.title = { text: step.text, progress };
  const before = fold.dim;
  fold.dim = (id) => lerp(before(id), 1, progress);
  for (const [id, tone] of fold.tones) {
    const left = tone.progress * (1 - progress);
    if (left > 0) fold.tones.set(id, { ...tone, progress: left });
    else fold.tones.delete(id);
  }
};

const tone =
  (token: Tone['token']): Apply =>
  (fold, step, progress) => {
    if (step.target !== undefined) fold.tones.set(step.target, { token, progress });
  };

/** The first reveal shows the target; a later one with `text` only swaps the text. */
const reveal: Apply = (fold, step, progress) => {
  if (step.target === undefined) return;
  const was = fold.reveals.get(step.target);
  const text = step.text === undefined ? {} : { text: step.text, textIn: progress };
  fold.reveals.set(step.target, { ...(was ?? { progress }), ...text });
};

const pill: Apply = (fold, step, progress) => {
  if (step.text !== undefined) fold.pill = { text: step.text, progress };
};

const APPLY: Readonly<Record<VisualAction['do'], Apply>> = {
  reveal,
  focus,
  win: tone('win'),
  lose: tone('lose'),
  pill,
  title,
};

function toneParts(fold: Fold, id: string): Pick<TargetState, 'dim' | 'tone'> {
  const toneNow = fold.tones.get(id);
  const loseDim = toneNow?.token === 'lose' ? lerp(1, DIM_OPACITY, toneNow.progress) : 1;
  const dim = Math.min(fold.dim(id), loseDim);
  return toneNow === undefined ? { dim } : { dim, tone: toneNow };
}

function targetState(fold: Fold, waitsFor: ReadonlySet<string>, id: string): TargetState {
  const shownBy = fold.reveals.get(id);
  const waiting = waitsFor.has(id) && shownBy === undefined;
  return {
    shown: waiting ? 0 : (shownBy?.progress ?? 1),
    waiting,
    ...(shownBy?.text === undefined ? {} : { text: shownBy.text, textIn: shownBy.textIn ?? 1 }),
    ...toneParts(fold, id),
  };
}

/**
 * The board's state on this frame: every action whose word is reached, applied in listed order
 * (easing over `motion.timing.itemInMs`). An action whose word is never shown never fires.
 */
export function boardState(
  actions: readonly VisualAction[] | undefined,
  ctx: FrameContext,
): BoardState {
  const steps = actions ?? [];
  const fold: Fold = { dim: () => 1, tones: new Map(), reveals: new Map() };
  for (const { step, progress } of activeSteps(steps, ctx.motion)) {
    APPLY[step.do](fold, step, progress);
  }
  const waitsFor = new Set(
    steps.flatMap((s) => (s.do === 'reveal' && s.target !== undefined ? [s.target] : [])),
  );
  return {
    has: steps.length > 0,
    anyReveal: waitsFor.size > 0,
    ...(fold.title === undefined ? {} : { title: fold.title }),
    ...(fold.pill === undefined ? {} : { pill: fold.pill }),
    target: (id) => targetState(fold, waitsFor, id),
  };
}
