// Visuals: data visuals from the template catalogue, with layout and data; suggestions from
// find_visual_moments; change layout or data, or remove.
import type { Visual } from '@reelsmith/schema';
import { api } from '../api.js';
import { nextId } from '../plan-slots.js';
import { field, h, section, select } from '../ui/dom.js';
import { iconButton, textButton } from '../ui/icons.js';
import {
  anchorOrPlayhead,
  emptyNote,
  listRow,
  one,
  selectionNote,
  type InspectorCtx,
} from './context.js';
import { dataProblem } from './form-rules.js';

interface Moment {
  readonly startWord: number;
  readonly endWord: number;
  readonly template: string;
  readonly text: string;
  readonly reason: string;
}

const moments: { forAnalysis?: string; list: Moment[] } = { list: [] };

function parseData(text: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(text) as unknown;
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

interface VisualForm {
  readonly template: HTMLSelectElement;
  readonly layout: HTMLSelectElement;
  readonly data: HTMLTextAreaElement;
  readonly problem: HTMLElement;
}

/** An inline alert under a data box; empty and hidden while the data is fine. */
function problemNote(): HTMLElement {
  return h('p', { class: 'render-failed', role: 'alert', hidden: true });
}

/** Shows what is wrong with the data (the text stays as typed); true when it is fine. */
function checkData(data: HTMLTextAreaElement, note: HTMLElement): boolean {
  const problem = dataProblem(data.value);
  note.textContent = problem ?? '';
  note.hidden = problem === undefined;
  return problem === undefined;
}

interface VisualDraft {
  readonly template: string;
  readonly layout: string;
  readonly data: string;
}

/** The unsaved "Add a visual" form: the tab is redrawn on any change (selecting words too). */
let visualDraft: VisualDraft | undefined;

function keepDraft(f: VisualForm): void {
  visualDraft = { template: f.template.value, layout: f.layout.value, data: f.data.value };
}

/** Puts the unsaved form back, unless its template has left the catalogue. */
function restoreDraft(f: VisualForm): void {
  if (visualDraft === undefined || visualDraft.template !== f.template.value) return;
  f.layout.value = visualDraft.layout;
  f.data.value = visualDraft.data;
}

function visualForm(ctx: InspectorCtx): VisualForm {
  const templates = ctx.state.assets?.templates ?? [];
  const f: VisualForm = {
    template: select(
      templates.map((t) => ({ value: t.id, label: t.id })),
      visualDraft?.template,
    ),
    layout: select([]),
    data: h('textarea', { class: 'input code', rows: 5, 'aria-label': 'Visual data (JSON)' }),
    problem: problemNote(),
  };
  const sync = () => {
    const t = templates.find((x) => x.id === f.template.value);
    f.layout.replaceChildren(...(t?.layouts ?? []).map((l) => h('option', { value: l, text: l })));
    f.data.value = JSON.stringify(t?.example ?? {}, null, 1);
  };
  sync();
  restoreDraft(f);
  f.template.addEventListener('change', () => {
    sync();
    keepDraft(f);
  });
  for (const control of [f.layout, f.data])
    control.addEventListener('input', () => {
      keepDraft(f);
    });
  return f;
}

function addVisual(ctx: InspectorCtx, f: VisualForm): void {
  const sel = anchorOrPlayhead(ctx);
  if (!checkData(f.data, f.problem)) return;
  const data = parseData(f.data.value);
  if (sel === undefined || data === undefined) return;
  visualDraft = undefined;
  const id = nextId(
    'vis',
    (ctx.state.plan?.visuals ?? []).map((v) => v.id),
  );
  const visual = { id, template: f.template.value, anchor: sel, layout: f.layout.value, data };
  void ctx.edit(one('add_visual', { visual }, `Add a ${f.template.value}`));
}

export function visualsTab(ctx: InspectorCtx): HTMLElement[] {
  const f = visualForm(ctx);
  const summary = ctx.state.assets?.templates.find((t) => t.id === f.template.value)?.summary;
  return [
    section('Add a visual', [
      selectionNote(ctx.state),
      field('Template', f.template, summary),
      field('Layout', f.layout, '“split”: visual on top, speaker below (9:16 and 1:1).'),
      field('Data', f.data),
      f.problem,
      textButton(
        'Add visual',
        () => {
          addVisual(ctx, f);
        },
        'primary',
      ),
    ]),
    momentsSection(ctx),
    listSection(ctx),
  ];
}

function momentsSection(ctx: InspectorCtx): HTMLElement {
  const analysisId = ctx.state.analysis?.id;
  const list = moments.forAnalysis === analysisId ? moments.list : [];
  const find = async () => {
    if (analysisId === undefined) return;
    const answer = await api.moments(analysisId);
    moments.forAnalysis = analysisId;
    moments.list = (answer['moments'] as Moment[] | undefined) ?? [];
    ctx.store.set({ lastChanges: [`${String(moments.list.length)} visual moment(s) found`] });
  };
  return section('Suggested moments', [
    textButton('Find moments', () => void find()),
    list.length === 0
      ? emptyNote('Numbers, steps, years, comparisons and places in the transcript.')
      : h(
          'ul',
          { class: 'list' },
          list.map((m) =>
            listRow(
              [
                h('strong', { text: m.template }),
                h('span', { text: `“${m.text}”` }),
                h('span', { class: 'muted', text: m.reason }),
              ],
              [
                textButton('Select', () => {
                  ctx.store.set({ selection: { startWord: m.startWord, endWord: m.endWord } });
                }),
              ],
            ),
          ),
        ),
  ]);
}

function listSection(ctx: InspectorCtx): HTMLElement {
  const visuals = ctx.state.plan?.visuals ?? [];
  return section(`Visuals (${String(visuals.length)})`, [
    visuals.length === 0
      ? emptyNote('No visuals yet.')
      : h(
          'ul',
          { class: 'list' },
          visuals.map((v) => visualRow(ctx, v)),
        ),
  ]);
}

function layoutSelect(ctx: InspectorCtx, visual: Visual): HTMLSelectElement {
  const layouts = ctx.state.assets?.templates.find((t) => t.id === visual.template)?.layouts ?? [
    visual.layout,
  ];
  const layout = select(
    layouts.map((l) => ({ value: l, label: l })),
    visual.layout,
  );
  layout.setAttribute('aria-label', `Layout of ${visual.id}`);
  layout.addEventListener('change', () => {
    void ctx.edit(
      one(
        'update_visual',
        { id: visual.id, changes: { layout: layout.value } },
        `${visual.id} layout ${layout.value}`,
      ),
    );
  });
  return layout;
}

function dataEditor(ctx: InspectorCtx, visual: Visual): HTMLElement {
  const data = h('textarea', {
    class: 'input code',
    rows: 3,
    'aria-label': `Data of ${visual.id}`,
  });
  data.value = JSON.stringify(visual.data);
  const note = problemNote();
  data.addEventListener('change', () => {
    if (!checkData(data, note)) return;
    const parsed = parseData(data.value);
    if (parsed !== undefined)
      void ctx.edit(
        one('update_visual', { id: visual.id, changes: { data: parsed } }, `${visual.id} data`),
      );
  });
  return h('div', {}, [data, note]);
}

function visualRow(ctx: InspectorCtx, visual: Visual): HTMLElement {
  const remove = () =>
    void ctx.edit(one('remove_visual', { id: visual.id }, `Remove ${visual.id}`));
  return listRow(
    [
      h('strong', { text: `${visual.id} · ${visual.template}` }),
      layoutSelect(ctx, visual),
      dataEditor(ctx, visual),
    ],
    [iconButton({ icon: 'trash', label: `Remove ${visual.id}`, onClick: remove })],
  );
}
