// Retakes: analyze kept the best take of each sentence said more than once and says why; each
// dropped take (and each hidden restart) is a cut to accept or reject. Pace cuts shorten long
// pauses and are optional.
import type { Cut, EditPlan } from '@reelsmith/schema';
import { featureApi } from '../feature-api.js';
import { h, section } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import { emptyNote, type InspectorCtx } from './context.js';
import {
  acceptEdit,
  cutOver,
  suggestions,
  tightenEdit,
  type CutNotes,
  type Suggestion,
} from './feature-model.js';
import { more, refresh, secs } from './panel-kit.js';

const loaded = new Map<string, CutNotes | null>();

function load(ctx: InspectorCtx, analysisId: string): void {
  loaded.set(analysisId, null);
  void featureApi
    .cutNotes(analysisId)
    .then((a) => {
      loaded.set(
        analysisId,
        (a.notes as CutNotes | null) ?? { takes: [], restarts: [], tighten: [] },
      );
      refresh(ctx.store);
    })
    .catch(() => undefined);
}

function row(ctx: InspectorCtx, plan: EditPlan, s: Suggestion): HTMLElement {
  const cut = cutOver(plan, s.range);
  const action =
    cut === undefined
      ? textButton('Cut it', () => void ctx.edit(acceptEdit(plan, s)), 'primary')
      : textButton(
          'Keep it',
          () =>
            void ctx.edit({
              commands: [{ op: 'remove_cut', id: cut.id }],
              description: `Keep the take at ${secs(s.range.startMs)}`,
            }),
        );
  return h('li', { class: 'beat retake' }, [
    h('div', { class: 'beat-head' }, [
      h('span', { class: 'mono', text: `${secs(s.range.startMs)}–${secs(s.range.endMs)}` }),
      h('span', {
        class: `badge ${cut === undefined ? 's-needs' : 's-ready'}`,
        text: cut === undefined ? 'Kept in' : 'Cut',
      }),
    ]),
    h('p', { class: 'beat-words', text: `“${s.text}”` }),
    h('p', { class: 'why', text: s.why }),
    action,
  ]);
}

function findButton(ctx: InspectorCtx, analysisId: string): HTMLElement {
  return section('Retakes', [
    h('p', {
      class: 'hint',
      text: 'Sentences said more than once: Reelsmith keeps the best take and says why.',
    }),
    textButton('Find retakes', () => {
      load(ctx, analysisId);
    }),
  ]);
}

function tightenSection(ctx: InspectorCtx, plan: EditPlan, cuts: readonly Cut[]): HTMLElement {
  const tightened = cuts.filter((c) => plan.cuts.some((p) => p.id === c.id)).length;
  const lines = cuts.map((c) =>
    h('li', { class: 'mono', text: `${c.id} · ${secs(c.range.startMs)}–${secs(c.range.endMs)}` }),
  );
  return section('Tighten pauses', [
    h('p', {
      class: 'hint',
      text: `${String(cuts.length)} ${cuts.length === 1 ? 'pause' : 'pauses'} over 0.26 s can be cut to 0.18 s for a quicker pace; ${String(tightened)} cut now.`,
    }),
    h('div', { class: 'btn-row' }, [
      textButton('Tighten all', () => void ctx.edit(tightenEdit(plan, cuts, true)), 'primary'),
      tightened === 0
        ? null
        : textButton('Keep the pauses', () => void ctx.edit(tightenEdit(plan, cuts, false))),
    ]),
    more('Show the pauses', [h('ul', { class: 'list' }, lines)]),
  ]);
}

export function retakeSections(ctx: InspectorCtx): HTMLElement[] {
  const { plan, analysis } = ctx.state;
  if (plan === undefined || analysis === undefined) return [];
  const notes = loaded.get(analysis.id);
  if (notes === undefined) return [findButton(ctx, analysis.id)];
  if (notes === null)
    return [section('Retakes', [h('p', { class: 'hint', text: 'Reading the retakes…' })])];
  const list = suggestions(notes);
  const rows = list.map((s) => row(ctx, plan, s));
  return [
    section(`Retakes (${String(list.length)})`, [
      list.length === 0
        ? emptyNote('No sentence was said twice and no restart was heard.')
        : h('ol', { class: 'beat-list' }, rows),
    ]),
    notes.tighten.length === 0 ? null : tightenSection(ctx, plan, notes.tighten),
  ].filter((n): n is HTMLElement => n !== null);
}
