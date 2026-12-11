import type { DirectorLine } from './director-lines.js';
import type { ScheduleInput } from './director-schedule-input.js';
import type { BeatIdea, DirectorBeat, StagePlace } from './director-types.js';

/** Cards that sit above the speaker on a stage (viz lays them out clear of the speaker). */
const STAGE_CARDS = new Set([
  'receipt-card',
  'stat-counter',
  'comparison-bars',
  'key-word',
  'short-list',
  'line-reveal',
  'steps-list',
  'timeline',
  'before-after',
  'progress-ring',
  'process-flow',
]);

/** A wide card wants the speaker centred below it; a number fits beside a smaller speaker. */
const UNDER_CARD: StagePlace = { position: 'center', scale: 0.6 };
const SMALL: StagePlace = { position: 'right', scale: 0.45 };
const WIDE_CARDS = new Set(['receipt-card', 'comparison-bars', 'short-list', 'steps-list']);

function base(line: DirectorLine) {
  return {
    id: line.id,
    startWord: line.startWord,
    endWord: line.endWord,
    startMs: line.startMs,
    endMs: line.endMs,
    text: line.text,
  };
}

/** The idea as it shows in a documentary: a card on a stage, anything else full screen. */
function staged(idea: BeatIdea): BeatIdea {
  if (STAGE_CARDS.has(idea.template)) {
    const why = `${idea.why} (on a stage: the card above the speaker)`;
    return { ...idea, treatment: 'stage', layout: 'behind-speaker', why };
  }
  return { ...idea, treatment: 'cover', layout: 'full-screen' };
}

const overlaps = (line: DirectorLine, span: { startWord: number; endWord: number }) =>
  line.startWord <= span.endWord && span.startWord <= line.endWord;

interface Ctx {
  readonly input: ScheduleInput;
  readonly avoid: readonly { startWord: number; endWord: number }[];
  /** Plain stages so far, so the speaker changes place from one to the next. */
  plain: number;
  /** The previous beat was a full-screen picture. */
  afterCover: boolean;
  /** Picture searches already given a beat: no shot twice in a reel. */
  readonly shown: Set<string>;
}

const isPicture = (idea: BeatIdea) => idea.template === 'photo';

/** The line's ideas as a documentary shows them, pictures already shown left out. */
function freshIdeas(ctx: Ctx, line: DirectorLine): BeatIdea[] {
  return (ctx.input.ideas.get(line.id) ?? [])
    .filter((idea) => !isPicture(idea) || !ctx.shown.has(idea.query ?? idea.onScreen))
    .map(staged);
}

function markShown(ctx: Ctx, idea: BeatIdea): void {
  if (isPicture(idea)) ctx.shown.add(idea.query ?? idea.onScreen);
}

/** With no picture on the hook line, the hook borrows the strongest one said this early. */
const HOOK_LOOK_MS = 8_000;

/** The strongest picture on the hook line, else on the lines that follow it soon. */
function hookPicture(ctx: Ctx, ideas: readonly BeatIdea[]): BeatIdea | undefined {
  const best = (list: readonly BeatIdea[]) =>
    list.filter(isPicture).sort((a, b) => b.score - a.score)[0];
  const own = best(ideas);
  if (own !== undefined) return own;
  const soon = ctx.input.lines.filter((l) => l.startMs < HOOK_LOOK_MS);
  return best(soon.flatMap((l) => freshIdeas(ctx, l)));
}

/** The hook: the strongest picture in the top half, the speaker below (a split). */
function hookSplit(
  ctx: Ctx,
  line: DirectorLine,
  ideas: readonly BeatIdea[],
): DirectorBeat | undefined {
  const picture = hookPicture(ctx, ideas);
  if (picture === undefined) return undefined;
  markShown(ctx, picture);
  const why =
    'the hook: the most striking picture on top, the speaker below; the shot changes by 2 s';
  const words = { startWord: line.startWord, endWord: line.endWord };
  const idea = { ...picture, ...words, treatment: 'split' as const, layout: 'split' as const, why };
  return { ...base(line), treatment: 'split', idea, why };
}

/** A key word alone is already in the caption: not worth a card. */
const MIN_CARD_SCORE = 2;
/** A stock picture right after another picture gives way to a stage: pictures and stages alternate. */
const STRONG_PICTURE = 3;

/** The idea the beat shows, or undefined for a plain stage. */
function shownIdea(ctx: Ctx, idea: BeatIdea | undefined): BeatIdea | undefined {
  if (idea === undefined) return undefined;
  if (idea.treatment === 'stage') return idea.score >= MIN_CARD_SCORE ? idea : undefined;
  return ctx.afterCover && idea.score < STRONG_PICTURE ? undefined : idea;
}

/** Why a line stays on the plain camera frame, or undefined when it gets a picture or stage. */
function speakerReason(ctx: Ctx, line: DirectorLine, last: boolean): string | undefined {
  const { cadence, durationMs } = ctx.input;
  if (line.startMs < cadence.hookMs) return 'the opening: the viewer meets the person first';
  if (last && line.startMs >= durationMs - cadence.closeMs)
    return 'the close: end on the person (call to action)';
  if (ctx.avoid.some((a) => overlaps(line, a))) return 'the plan already shows something here';
  return undefined;
}

function plainStage(ctx: Ctx, line: DirectorLine, ideas: readonly BeatIdea[]): DirectorBeat {
  ctx.plain += 1;
  ctx.afterCover = false;
  const stage = ctx.plain % 2 === 1 ? SMALL : UNDER_CARD;
  const why =
    ideas.length === 0
      ? 'nothing to show without guessing: the speaker on a stage, between pictures'
      : 'the speaker on a stage between pictures (swap in an alternative for a picture or card)';
  const alts = ideas.length === 0 ? {} : { alternatives: ideas.slice(0, 3) };
  return { ...base(line), treatment: 'stage', stage, why, ...alts };
}

function beatFor(ctx: Ctx, line: DirectorLine, last: boolean): DirectorBeat {
  const reason = speakerReason(ctx, line, last);
  const ideas = freshIdeas(ctx, line);
  const hook = line.startMs < ctx.input.cadence.hookMs ? hookSplit(ctx, line, ideas) : undefined;
  if (hook !== undefined) return hook;
  if (reason !== undefined) {
    ctx.afterCover = false;
    const alts = ideas.length === 0 ? {} : { alternatives: ideas.slice(0, 3) };
    return { ...base(line), treatment: 'speaker', why: reason, ...alts };
  }
  const idea = shownIdea(ctx, ideas[0]);
  if (idea === undefined) return plainStage(ctx, line, ideas);
  const rest = ideas.slice(1, 4);
  const alts = rest.length === 0 ? {} : { alternatives: rest };
  ctx.afterCover = idea.treatment !== 'stage';
  markShown(ctx, idea);
  if (idea.treatment !== 'stage')
    return { ...base(line), treatment: 'cover', idea, why: idea.why, ...alts };
  const stage = WIDE_CARDS.has(idea.template) ? UNDER_CARD : SMALL;
  return { ...base(line), treatment: 'stage', idea, stage, why: idea.why, ...alts };
}

/**
 * The documentary schedule: every short beat after the hook gets a picture (full screen) or a
 * stage (the speaker cut out on plain white, a card above them when the beat has
 * one), so the plain camera frame shows only at the opening, the close and where the plan
 * already has a visual. Beats meet back to back; the speaker's place changes stage to stage.
 */
export function scheduleStaged(input: ScheduleInput): DirectorBeat[] {
  const ctx: Ctx = {
    ...{ input, avoid: input.avoid ?? [], plain: 0, afterCover: false },
    shown: new Set<string>(),
  };
  return input.lines.map((line, k) => beatFor(ctx, line, k === input.lines.length - 1));
}

/** The plan's stages for the director's stage beats, ready for revise add_stage. */
export function planStages(beats: readonly DirectorBeat[]) {
  return beats
    .filter((beat) => beat.treatment === 'stage')
    .map((beat) => ({
      id: `stage-${beat.id}`,
      anchor: { startWord: beat.startWord, endWord: beat.endWord },
      ...(beat.stage === undefined ? {} : { speaker: beat.stage }),
    }));
}
