// B-roll director, steps 2–4: source the approved beats (pictures to pick from, receipt cards
// to read), place everything in one undoable revise, then check the result.
import { toast } from '../actions.js';
import { errorText } from '../api.js';
import type { Command } from '../commands.js';
import { featureApi, type PlacingAnswer } from '../feature-api.js';
import { h } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import { emptyNote, type InspectorCtx } from './context.js';
import {
  approvals,
  chosenPicks,
  stageCommands,
  directorFor,
  parseSourceLabel,
  type DirectorState,
  type Sourced,
  type SourcedBeat,
} from './broll-state.js';
import { receiptCard } from './broll-receipt.js';
import { noteList, picturePicker, refresh, runLong, runRow, secs } from './panel-kit.js';

const SOURCE_KEY = 'broll-source';
const PLACE_KEY = 'broll-place';

const STATUS_WORDS: Readonly<Record<SourcedBeat['status'], string>> = {
  ready: 'Ready',
  pick: 'Pick a picture',
  needs: 'Needs more',
  failed: 'Could not get it',
  off: 'Off',
};

async function source(ctx: InspectorCtx, s: DirectorState): Promise<void> {
  const approve = approvals(s);
  if (s.plan === undefined || approve.length === 0) return;
  const planBrollId = s.plan.planBrollId;
  const answer = await runLong(ctx.store, {
    key: SOURCE_KEY,
    label: `Getting ${String(approve.length)} beats`,
    work: (signal) => featureApi.brollSource({ planBrollId, approve }, signal),
  });
  if (answer === undefined) return;
  if (!answer.ok) {
    toast(ctx.store, errorText(answer), 'error');
    return;
  }
  s.sourced = answer as unknown as Sourced;
  s.chosen.clear();
  s.placed = [];
  refresh(ctx.store);
}

export function sourceSection(ctx: InspectorCtx): HTMLElement[] {
  const s = directorFor(ctx.state.analysis?.id ?? '');
  if (s.plan === undefined) return [];
  const count = approvals(s).length;
  return [
    runRow(SOURCE_KEY) ??
      textButton(
        count === 0 ? 'Approve a beat to get it' : `Get ${String(count)} approved beats`,
        () => void source(ctx, s),
        count === 0 ? '' : 'primary',
      ),
    ...(s.sourced === undefined ? [] : sourcedList(ctx, s, s.sourced)),
  ];
}

function sourcedList(ctx: InspectorCtx, s: DirectorState, sourced: Sourced): HTMLElement[] {
  const rows = sourced.beats.map((beat) => sourcedRow(ctx, { s, sourced, beat }));
  return [
    h('ol', { class: 'beat-list', 'aria-label': 'What was found' }, rows),
    placeButton(ctx, s, sourced),
    noteList(s.placed),
  ].filter((n): n is HTMLElement => n !== null);
}

function beatPictures(
  ctx: InspectorCtx,
  req: { s: DirectorState; sourced: Sourced; beat: SourcedBeat },
): HTMLElement[] {
  const { s, beat } = req;
  const images = req.sourced.images.filter((img) => parseSourceLabel(img.label)?.beat === beat.id);
  const chosen = s.chosen.get(beat.id) ?? beat.candidates?.[0]?.id;
  if (images.length === 0) return licenceLines(beat, chosen);
  const picker = picturePicker({
    images,
    chosen,
    idOf: (img) => parseSourceLabel(img.label)?.id ?? '',
    onPick: (id) => {
      s.chosen.set(beat.id, id);
      refresh(ctx.store);
    },
  });
  return [picker, ...licenceLines(beat, chosen)];
}

function sourcedRow(
  ctx: InspectorCtx,
  req: { s: DirectorState; sourced: Sourced; beat: SourcedBeat },
): HTMLElement {
  const { beat } = req;
  const planned = req.s.plan?.beats.find((b) => b.id === beat.id);
  return h('li', { class: `beat status-${beat.status}` }, [
    h('div', { class: 'beat-head' }, [
      h('span', { class: 'mono', text: planned === undefined ? beat.id : secs(planned.startMs) }),
      h('span', { class: `badge s-${beat.status}`, text: STATUS_WORDS[beat.status] }),
    ]),
    planned?.idea === undefined ? null : h('p', { text: planned.idea.onScreen }),
    beat.message === undefined ? null : h('p', { class: 'muted', text: beat.message }),
    beat.receipt === undefined ? null : receiptCard(beat.receipt),
    ...beatPictures(ctx, req),
  ]);
}

function licenceLines(beat: SourcedBeat, chosen: string | undefined): HTMLElement[] {
  const c = beat.candidates?.find((x) => x.id === chosen);
  if (c === undefined) return [];
  const credit = c.creator === undefined ? '' : ` · by ${c.creator}`;
  return [h('p', { class: 'muted credit', text: `${c.title} · ${c.licence}${credit}` })];
}

function placeButton(ctx: InspectorCtx, s: DirectorState, sourced: Sourced): HTMLElement {
  const total = sourced.commands.length + sourced.picks.length;
  if (total === 0)
    return emptyNote('Nothing to place yet: give the beats what they need and get them again.');
  if (s.placed.length > 0) return h('span', { hidden: true });
  return (
    runRow(PLACE_KEY) ??
    textButton(`Place ${String(total)} on the reel`, () => void place(ctx, s, sourced), 'primary')
  );
}

/** Graphics and receipts are ready; pictures are fetched first. All of it is one revise. */
async function place(ctx: InspectorCtx, s: DirectorState, sourced: Sourced): Promise<void> {
  const picks = chosenPicks(s);
  const planId = ctx.store.get().planId;
  const fetched = await runLong(ctx.store, {
    key: PLACE_KEY,
    label: 'Fetching the pictures',
    work: async (signal): Promise<PlacingAnswer | undefined> =>
      picks.length === 0
        ? { ok: true, commands: [] }
        : featureApi.brollGet({ picks, ...(planId === undefined ? {} : { planId }) }, signal),
  });
  if (fetched === undefined) return;
  if (!fetched.ok) toast(ctx.store, `Pictures: ${errorText(fetched)}`, 'error');
  const commands: Command[] = [
    ...stageCommands(s),
    ...sourced.commands,
    ...(fetched.ok ? (fetched.commands ?? []) : []),
  ];
  if (commands.length === 0) return;
  const ok = await ctx.edit({
    commands,
    description: `Place B-roll (${String(commands.length)} visuals)`,
  });
  s.placed = ok ? [`Placed ${String(commands.length)} visuals. Undo takes them all off.`] : [];
  refresh(ctx.store);
}
