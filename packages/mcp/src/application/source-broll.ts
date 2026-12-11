import {
  engineError,
  err,
  ok,
  type EngineError,
  type Result,
  type Visual,
} from '@reelsmith/schema';
import type { StoredBrollPlan } from '../domain/broll-plan-record.js';
import type { BeatIdea, DirectorBeat } from '../domain/director-types.js';
import { costLine, GENERATION_GATES, nextGate } from '../domain/generation-gate.js';
import type { Receipt, ReceiptMessage } from '../domain/receipt.js';
import { receiptCardData } from '../domain/receipt-card.js';
import type {
  BrollCandidate,
  BrollLibrary,
  BrollThumbnail,
  FootageShot,
} from '../ports/broll-library.port.js';
import type { BrollGenerator } from '../ports/broll-generator.port.js';
import type { VisualCatalog, VisualFrameCheck } from '../ports/catalog.port.js';
import type { PastedChat, ReceiptSource } from '../ports/receipt-source.port.js';
import type { WorkStore } from '../ports/work-store.port.js';
import { visualFrames } from './plan-edit.js';
import { footageBeat, footagePool, type FootagePool } from './source-footage.js';
import { layoutPictureBeat, pictureBeat } from './source-pictures.js';

export interface SourceDeps {
  readonly work: WorkStore;
  readonly visuals: VisualCatalog;
  readonly broll: BrollLibrary;
  readonly receipts: ReceiptSource;
  readonly generator: BrollGenerator;
  /** The frames visuals are checked on; the plan's canvases and caption band when it has one. */
  readonly frames?: readonly VisualFrameCheck[];
  /** Shots of the folder's videos: picture beats take these first. */
  readonly footage?: FootagePool;
}

interface ChatChoice {
  readonly where?: string | undefined;
  readonly messages: readonly { readonly author?: string | undefined; readonly text: string }[];
  readonly showNames?: boolean | undefined;
}

function pastedChat(chat: ChatChoice): PastedChat {
  const messages: ReceiptMessage[] = chat.messages.map((m) =>
    m.author === undefined ? { text: m.text } : { author: m.author, text: m.text },
  );
  return {
    platform: 'discord',
    messages,
    ...(chat.where === undefined ? {} : { where: chat.where }),
    ...(chat.showNames === undefined ? {} : { showNames: chat.showNames }),
  };
}

/** The agent's approval of one beat, with anything the beat still needs. */
export interface BeatChoice {
  readonly id: string;
  /** Use alternative n (1-based, from plan_broll) instead of the director's pick. */
  readonly alt?: number | undefined;
  /** A public link for a receipt beat. */
  readonly url?: string | undefined;
  /** Stricter search words for a picture beat: the setting and the thing. */
  readonly query?: string | undefined;
  /** Slot data for a graphic, written from the speaker's words. */
  readonly data?: Readonly<Record<string, unknown>> | undefined;
  /** A chat the user pasted (Discord is never fetched). */
  readonly chat?: ChatChoice | undefined;
}

export interface SourceBrollRequest {
  readonly planBrollId: string;
  readonly approve: readonly BeatChoice[];
  readonly perBeat: number;
  readonly signal?: AbortSignal | undefined;
}

type SourcedStatus = 'ready' | 'pick' | 'needs' | 'failed' | 'off';

export interface SourcedBeat {
  readonly beat: DirectorBeat;
  readonly idea: BeatIdea;
  readonly status: SourcedStatus;
  readonly visual?: Visual;
  /** A footage beat's later pieces, each a fresh shot. */
  readonly more?: readonly Visual[];
  readonly shots?: readonly FootageShot[];
  readonly candidates?: readonly BrollCandidate[];
  /** Per candidate: how many search words its title or tags name. */
  readonly matches?: readonly number[];
  /** The words a picture beat searched for. */
  readonly query?: string;
  readonly thumbnails?: readonly BrollThumbnail[];
  readonly receipt?: Receipt;
  readonly message?: string;
}

/** Card text lengths tried, longest first, until the card fits the frame. */
const CARD_TEXT = [200, 150, 110, 80, 55];
/** Excerpt lengths tried for each card text length, before the card goes without one. */
const EXCERPT_TEXT = [200, 150, 110, 80, 60];
/** A quoted card's headline may be cut shorter: at the 4% text floor the quote needs the room. */
const QUOTED_TEXT = [...CARD_TEXT, 45];

/** A stage card sits on white: dark ink, its key word on a yellow box (paper). */
export function themeFor(idea: Pick<BeatIdea, 'treatment' | 'template'>): string {
  if (idea.treatment === 'stage') return 'paper';
  return idea.treatment === 'cover' && idea.template !== 'photo' ? 'cover' : 'style-default';
}

function visualFor(
  beat: DirectorBeat,
  idea: BeatIdea,
  data: Readonly<Record<string, unknown>>,
): Visual {
  return {
    id: `broll-${beat.id}`,
    template: idea.template,
    anchor: { startWord: idea.startWord, endWord: idea.endWord },
    layout: idea.layout,
    data: { ...data },
    theme: themeFor(idea),
  };
}

/** Errors on every frame the plan renders, captions included, as plan_edit will see them. */
function errorsOf(deps: SourceDeps, visual: Visual): string[] {
  const frames = deps.frames ?? [{ canvas: '9:16' }];
  const all = frames.flatMap((frame) =>
    deps.visuals
      .validate(visual, frame)
      .filter((issue) => issue.severity === 'error')
      .map((issue) => `${issue.path}: ${issue.message}`),
  );
  return [...new Set(all)];
}

async function planFrames(
  deps: SourceDeps,
  planId: string | undefined,
): Promise<VisualFrameCheck[] | undefined> {
  if (planId === undefined) return undefined;
  const plan = await deps.work.loadPlan(planId);
  if (!plan.ok) return undefined;
  const frameOf = await visualFrames(deps.visuals, plan.value);
  return plan.value.canvases.map(frameOf);
}

function graphic(
  deps: SourceDeps,
  at: { beat: DirectorBeat; idea: BeatIdea; choice: BeatChoice },
): SourcedBeat {
  const { beat, idea, choice } = at;
  const data = choice.data ?? idea.data;
  if (data === undefined)
    return { beat, idea, status: 'needs', message: idea.needs ?? 'data from the words' };
  const visual = visualFor(beat, idea, data);
  const problems = errorsOf(deps, visual);
  if (problems.length > 0) return { beat, idea, status: 'needs', message: problems.join('; ') };
  return { beat, idea, status: 'ready', visual };
}

/** Card data to try, longest first: quoting the story (when it was read), then plain. */
function cardTries(receipt: Receipt, line: string): Record<string, unknown>[] {
  const quotes =
    receipt.passages === undefined ? [] : EXCERPT_TEXT.map((chars) => ({ line, chars }));
  const quoted = QUOTED_TEXT.flatMap((chars) =>
    quotes.map((quote) => receiptCardData(receipt, chars, quote)),
  );
  return [...quoted, ...CARD_TEXT.map((chars) => receiptCardData(receipt, chars))];
}

function cardFrom(
  deps: SourceDeps,
  at: { beat: DirectorBeat; idea: BeatIdea },
  receipt: Receipt,
): SourcedBeat {
  const { beat, idea } = at;
  for (const data of cardTries(receipt, beat.text)) {
    const visual = visualFor(beat, idea, data);
    if (errorsOf(deps, visual).length === 0)
      return { beat, idea, status: 'ready', visual, receipt };
  }
  const visual = visualFor(beat, idea, receiptCardData(receipt, CARD_TEXT.at(-1) ?? 55));
  return { beat, idea, status: 'needs', receipt, message: errorsOf(deps, visual).join('; ') };
}

function readReceipt(
  deps: SourceDeps,
  at: { idea: BeatIdea; choice: BeatChoice; signal?: AbortSignal | undefined },
): Promise<Result<Receipt, EngineError>> {
  const { chat, url } = at.choice;
  if (chat !== undefined) return deps.receipts.pasted(pastedChat(chat));
  if (url !== undefined) return deps.receipts.fetch(url, { signal: at.signal });
  return Promise.resolve(err(engineError('RECEIPT_NEEDS_URL', at.idea.needs ?? 'a public URL')));
}

async function receiptBeat(
  deps: SourceDeps,
  at: { beat: DirectorBeat; idea: BeatIdea; choice: BeatChoice; signal?: AbortSignal | undefined },
): Promise<SourcedBeat> {
  const { beat, idea } = at;
  const got = await readReceipt(deps, at);
  if (!got.ok)
    return {
      beat,
      idea,
      status: got.error.code === 'RECEIPT_NEEDS_URL' ? 'needs' : 'failed',
      message: `${got.error.code}: ${got.error.message}${got.error.hint === undefined ? '' : ` ${got.error.hint}`}`,
    };
  return cardFrom(deps, at, got.value);
}

function generated(deps: SourceDeps, at: { beat: DirectorBeat; idea: BeatIdea }): SourcedBeat {
  const first = nextGate(undefined) ?? 'metaphor';
  const cost = costLine(first, deps.generator.estimate({ step: first, metaphor: at.beat.text }));
  const gates = GENERATION_GATES.join(' → ');
  return {
    ...at,
    status: 'off',
    message: `AI B-roll is off (available later). It would run ${gates}, each approved after its cost is shown; first, ${cost}`,
  };
}

function chosenIdea(beat: DirectorBeat, choice: BeatChoice): BeatIdea | undefined {
  if (choice.alt === undefined) return beat.idea;
  return beat.alternatives?.[choice.alt - 1];
}

async function sourceOne(
  deps: SourceDeps,
  at: { beat: DirectorBeat; choice: BeatChoice; req: SourceBrollRequest },
): Promise<SourcedBeat | undefined> {
  const idea = chosenIdea(at.beat, at.choice);
  if (idea === undefined) return undefined;
  const ctx = { beat: at.beat, idea, choice: at.choice, req: at.req, signal: at.req.signal };
  switch (idea.route) {
    case 'own-graphic':
      return graphic(deps, ctx);
    case 'receipt':
      return receiptBeat(deps, ctx);
    case 'generate':
      return generated(deps, ctx);
    default:
      if (idea.broll !== undefined)
        return layoutPictureBeat(deps.broll, {
          ...ctx,
          query: at.choice.query,
          perBeat: Math.max(at.req.perBeat, idea.broll.pictures),
        });
      if (deps.footage !== undefined)
        return footageBeat(deps.footage, { ...ctx, query: at.choice.query });
      return pictureBeat(deps.broll, { ...ctx, query: at.choice.query, perBeat: at.req.perBeat });
  }
}

function unknownBeats(
  plan: StoredBrollPlan,
  approve: readonly BeatChoice[],
): Result<never, EngineError> | undefined {
  const bad = approve.find((c) => {
    const beat = plan.beats.find((b) => b.id === c.id);
    return beat === undefined || chosenIdea(beat, c) === undefined;
  });
  if (bad === undefined) return undefined;
  const known = plan.beats
    .filter((b) => b.idea !== undefined || (b.alternatives ?? []).length > 0)
    .map((b) => b.id);
  return err(
    engineError(
      'BROLL_BEAT_UNKNOWN',
      `Beat "${bad.id}"${bad.alt === undefined ? '' : ` alternative ${String(bad.alt)}`} is not in ${plan.id}.`,
      `Approve beats from plan_broll: ${known.join(', ')}.`,
    ),
  );
}

/**
 * Picture searches one after another: run side by side they queue behind the web source's
 * pacing and time out.
 */
function oneSearchAtATime(library: BrollLibrary): BrollLibrary {
  let last: Promise<unknown> = Promise.resolve();
  return {
    ...library,
    search: (query, options) => {
      const next = last.then(() => library.search(query, options));
      last = next.catch(() => undefined);
      return next;
    },
  };
}

/** Each approved beat sourced side by side: graphics built, receipts fetched, pictures searched. */
export async function sourceBroll(
  deps: SourceDeps,
  req: SourceBrollRequest,
): Promise<Result<{ plan: StoredBrollPlan; beats: SourcedBeat[] }, EngineError>> {
  const plan = await deps.work.loadBrollPlan(req.planBrollId);
  if (!plan.ok) return plan;
  const bad = unknownBeats(plan.value, req.approve);
  if (bad !== undefined) return bad;
  const frames = await planFrames(deps, plan.value.planId);
  const footage = await footagePool(deps, { ...plan.value, signal: req.signal });
  const paced = {
    ...deps,
    broll: oneSearchAtATime(deps.broll),
    ...(frames === undefined ? {} : { frames }),
    ...(footage === undefined ? {} : { footage }),
  };
  const beats = await Promise.all(
    req.approve.map((choice) => {
      const beat = plan.value.beats.find((b) => b.id === choice.id);
      return beat === undefined
        ? Promise.resolve(undefined)
        : sourceOne(paced, { beat, choice, req });
    }),
  );
  return ok({ plan: plan.value, beats: beats.filter((b): b is SourcedBeat => b !== undefined) });
}
