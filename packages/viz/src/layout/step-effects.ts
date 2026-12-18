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
  /**
   * The text shown before the latest reveal with `text`, to cross-fade from (out by `textIn`).
   * Absent for the first reveal with text: fall back to the data's own value.
   */
  readonly prevText?: string;
  /** Opacity factor: 1, or eased down to DIM_OPACITY (outside the focus, or a loser). */
  readonly dim: number;
  /** `win` or `lose` colouring, eased in by `progress`; absent once a `title` cleared it. */
  readonly tone?: { readonly token: 'win' | 'lose'; readonly progress: number };
}

/** A replaceable board text (title, pill): `progress` eases 0..1 from `prevText` to `text`. */
export interface BoardText {
  readonly text: string;
  readonly progress: number;
  /** The previous action's text; absent for the first (fall back to the data's own). */
  readonly prevText?: string;
}

/** A board's state on one frame, folded from its `data.actions` (Decisions 2 and 3). */
export interface BoardState {
  /** The visual has at least one action. */
  readonly has: boolean;
  /** The visual has at least one targeted `reveal`: it replaces a template's own build-in. */
  readonly anyReveal: boolean;
  /** The latest reached `title` text, eased in by `progress`. */
  readonly title?: BoardText;
  /** The latest reached `pill` text, eased in by `progress`. */
  readonly pill?: BoardText;
  /** The most recently reached targeted reveal (for the lists' accent hand-off). */
  readonly latestReveal?: { readonly id: string; readonly progress: number };
  readonly target: (id: string) => TargetState;
}

type Dim = (id: string) => number;
type Tone = NonNullable<TargetState['tone']>;
interface Revealed {
  readonly progress: number;
  readonly text?: string;
  readonly textIn?: number;
  readonly prevText?: string;
}
interface Fold {
  dim: Dim;
  readonly tones: Map<string, Tone>;
  readonly reveals: Map<string, Revealed>;
  title?: BoardState['title'];
  pill?: BoardState['pill'];
  latestReveal?: BoardState['latestReveal'];
}
type Apply = (fold: Fold, step: VisualAction, progress: number) => void;

/** A new title or pill text, remembering the one it replaces. */
function boardText(was: BoardText | undefined, text: string, progress: number): BoardText {
  return was === undefined ? { text, progress } : { text, progress, prevText: was.text };
}

const lerp = (from: number, to: number, t: number): number => from + (to - from) * t;

/** Focus moves the dimming: its target eases to 1, every other id to DIM_OPACITY. */
const focus: Apply = (fold, step, progress) => {
  const { target } = step;
  if (target === undefined) return;
  const before = fold.dim;
  fold.dim = (id) => lerp(before(id), id === target ? 1 : DIM_OPACITY, progress);
};

/** Title replaces the title text and eases focus, win, lose and the pill away (a clean scenario). */
const title: Apply = (fold, step, progress) => {
  if (step.text !== undefined) fold.title = boardText(fold.title, step.text, progress);
  const before = fold.dim;
  fold.dim = (id) => lerp(before(id), 1, progress);
  for (const [id, tone] of fold.tones) {
    const left = tone.progress * (1 - progress);
    if (left > 0) fold.tones.set(id, { ...tone, progress: left });
    else fold.tones.delete(id);
  }
  fold.pill = fadedPill(fold.pill, progress);
};

/** The pill eased out by a title: its progress shrinks to 0, with no cross-fade back. */
function fadedPill(pill: BoardText | undefined, progress: number): BoardText | undefined {
  const left = (pill?.progress ?? 0) * (1 - progress);
  return pill === undefined || left <= 0 ? undefined : { text: pill.text, progress: left };
}

const tone =
  (token: Tone['token']): Apply =>
  (fold, step, progress) => {
    if (step.target !== undefined) fold.tones.set(step.target, { token, progress });
  };

/** The first reveal shows the target; a later one with `text` only swaps the text. */
const reveal: Apply = (fold, step, progress) => {
  const { target } = step;
  if (target === undefined) return;
  const was = fold.reveals.get(target);
  fold.reveals.set(target, { ...(was ?? { progress }), ...swappedText(was, step.text, progress) });
  fold.latestReveal = { id: target, progress };
};

function swappedText(
  was: Revealed | undefined,
  text: string | undefined,
  textIn: number,
): Partial<Revealed> {
  if (text === undefined) return {};
  return was?.text === undefined ? { text, textIn } : { text, textIn, prevText: was.text };
}

const pill: Apply = (fold, step, progress) => {
  if (step.text !== undefined) fold.pill = boardText(fold.pill, step.text, progress);
};

const APPLY: Readonly<Record<VisualAction['do'], Apply>> = {
  reveal,
  focus,
  win: tone('win'),
  lose: tone('lose'),
  pill,
  title,
};

/** A loser eases down to DIM_OPACITY; a winner eases up to full strength, even outside the focus. */
function toneParts(fold: Fold, id: string): Pick<TargetState, 'dim' | 'tone'> {
  const toneNow = fold.tones.get(id);
  const focusDim = fold.dim(id);
  if (toneNow === undefined) return { dim: focusDim };
  const dim =
    toneNow.token === 'win'
      ? lerp(focusDim, 1, toneNow.progress)
      : Math.min(focusDim, lerp(1, DIM_OPACITY, toneNow.progress));
  return { dim, tone: toneNow };
}

function targetState(fold: Fold, waitsFor: ReadonlySet<string>, id: string): TargetState {
  const shownBy = fold.reveals.get(id);
  const waiting = waitsFor.has(id) && shownBy === undefined;
  return {
    shown: waiting ? 0 : (shownBy?.progress ?? 1),
    waiting,
    ...textParts(shownBy),
    ...toneParts(fold, id),
  };
}

function textParts(
  shownBy: Revealed | undefined,
): Pick<TargetState, 'text' | 'textIn' | 'prevText'> {
  if (shownBy?.text === undefined) return {};
  const { text, textIn = 1, prevText } = shownBy;
  return prevText === undefined ? { text, textIn } : { text, textIn, prevText };
}

/** Every `text` the reveals on `id` will show, so a template can size for the widest. */
export function revealTexts(actions: readonly VisualAction[] | undefined, id: string): string[] {
  return (actions ?? []).flatMap((a) =>
    a.do === 'reveal' && a.target === id && a.text !== undefined ? [a.text] : [],
  );
}

/**
 * The board's state on this frame: every action whose word is reached, applied in listed order
 * (easing over `motion.timing.itemInMs`). An action whose word is never shown never fires.
 */
export function boardState(
  actions: readonly VisualAction[] | undefined,
  ctx: Pick<FrameContext, 'motion'>,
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
    ...(fold.latestReveal === undefined ? {} : { latestReveal: fold.latestReveal }),
    target: (id) => targetState(fold, waitsFor, id),
  };
}
