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
import type { BrollCandidate, BrollLibrary, BrollThumbnail } from '../ports/broll-library.port.js';
import type { BrollGenerator } from '../ports/broll-generator.port.js';
import type { VisualCatalog } from '../ports/catalog.port.js';
import type { PastedChat, ReceiptSource } from '../ports/receipt-source.port.js';
import type { WorkStore } from '../ports/work-store.port.js';

export interface SourceDeps {
  readonly work: WorkStore;
  readonly visuals: VisualCatalog;
  readonly broll: BrollLibrary;
  readonly receipts: ReceiptSource;
  readonly generator: BrollGenerator;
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
  readonly candidates?: readonly BrollCandidate[];
  readonly thumbnails?: readonly BrollThumbnail[];
  readonly receipt?: Receipt;
  readonly message?: string;
}

/** Card text lengths tried, longest first, until the card fits the frame. */
const CARD_TEXT = [200, 150, 110, 80, 55];

function visualFor(
  beat: DirectorBeat,
  idea: BeatIdea,
  data: Readonly<Record<string, unknown>>,
): Visual {
  const opaque = idea.treatment === 'cover' && idea.template !== 'photo';
  return {
    id: `broll-${beat.id}`,
    template: idea.template,
    anchor: { startWord: idea.startWord, endWord: idea.endWord },
    layout: idea.layout,
    data: { ...data },
    theme: opaque ? 'cover' : 'style-default',
  };
}

function errorsOf(deps: SourceDeps, visual: Visual): string[] {
  return deps.visuals
    .validate(visual, { canvas: '9:16' })
    .filter((issue) => issue.severity === 'error')
    .map((issue) => `${issue.path}: ${issue.message}`);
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

function cardFrom(
  deps: SourceDeps,
  at: { beat: DirectorBeat; idea: BeatIdea },
  receipt: Receipt,
): SourcedBeat {
  const { beat, idea } = at;
  for (const chars of CARD_TEXT) {
    const visual = visualFor(beat, idea, receiptCardData(receipt, chars));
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

async function pictureBeat(
  deps: SourceDeps,
  at: { beat: DirectorBeat; idea: BeatIdea; req: SourceBrollRequest },
): Promise<SourcedBeat> {
  const { beat, idea, req } = at;
  const found = await deps.broll.search(idea.query ?? beat.text, {
    limit: req.perBeat,
    signal: req.signal,
  });
  if (!found.ok) return { beat, idea, status: 'failed', message: found.error.message };
  if (found.value.length === 0)
    return {
      beat,
      idea,
      status: 'needs',
      message: `no own or CC0 picture of "${idea.query ?? ''}": drop a picture in the B-roll folder, pick an alternative, or skip`,
    };
  const thumbs = await Promise.all(
    found.value.slice(0, 2).map((c) => deps.broll.thumbnail(c.id, { signal: req.signal })),
  );
  const thumbnails = thumbs.filter((t): t is BrollThumbnail => t !== undefined);
  return { beat, idea, status: 'pick', candidates: found.value, thumbnails };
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
      return pictureBeat(deps, ctx);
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
  const paced = { ...deps, broll: oneSearchAtATime(deps.broll) };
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
