// Look / Grade: the base LUT and strength for the whole reel, plus looks on spans of words.
import type { Grade, GradeRange } from '@reelsmith/schema';
import { field, h, input, section, select } from '../ui/dom.js';
import { iconButton, textButton } from '../ui/icons.js';
import {
  anchorOrPlayhead,
  emptyNote,
  listRow,
  one,
  selectionNote,
  type InspectorCtx,
} from './context.js';
import { renderLookSections } from './look-render.js';

function lutOptions(ctx: InspectorCtx) {
  const luts = ctx.state.assets?.luts ?? [];
  const label = (l: (typeof luts)[number]) => (l.title === '' ? l.id : `${l.id} — ${l.title}`);
  return [
    { value: 'neutral', label: 'neutral (no look)' },
    ...luts.map((l) => ({ value: l.id, label: label(l) })),
  ];
}

function slider(value: number, label: string): { node: HTMLElement; read: () => number } {
  const range = input({
    type: 'range',
    min: 0,
    max: 100,
    step: 1,
    value: Math.round(value * 100),
    'aria-label': label,
  });
  const out = h('output', { class: 'mono', text: `${range.value}%` });
  range.addEventListener('input', () => {
    out.textContent = `${range.value}%`;
  });
  return {
    node: h('div', { class: 'slider' }, [range, out]),
    read: () => Number(range.value) / 100,
  };
}

export function lookTab(ctx: InspectorCtx): HTMLElement[] {
  const grade = ctx.state.plan?.grade;
  const lut = select(lutOptions(ctx), grade?.lutId ?? 'neutral');
  const strength = slider(grade?.strength ?? 1, 'Base look strength');
  const save = () => {
    const next: Record<string, unknown> = { lutId: lut.value, strength: strength.read() };
    if (grade?.ranges !== undefined) next['ranges'] = grade.ranges;
    void ctx.edit(one('set_grade', { grade: next }, `Look ${lut.value}`));
  };
  const clear = () => void ctx.edit(one('clear_grade', {}, 'Clear the look'));
  return [
    section('Base look', [
      field('LUT', lut),
      field('Strength', strength.node),
      h('div', { class: 'btn-row' }, [
        textButton('Apply look', save, 'primary'),
        grade === undefined ? null : textButton('Clear look', clear, 'danger'),
      ]),
    ]),
    rangesSection(ctx, grade),
    ...renderLookSections(ctx),
  ];
}

/** Replaces the span looks, keeping the base look (or none: neutral at 0). */
function setRanges(
  ctx: InspectorCtx,
  req: { grade: Grade | undefined; ranges: GradeRange[]; description: string },
) {
  const base = req.grade ?? { lutId: 'neutral', strength: 0 };
  const grade = { lutId: base.lutId, strength: base.strength, ranges: req.ranges };
  void ctx.edit(one('set_grade', { grade }, req.description));
}

function rangeRow(
  ctx: InspectorCtx,
  req: { grade: Grade | undefined; index: number },
): HTMLElement {
  const ranges = req.grade?.ranges ?? [];
  const r = ranges[req.index];
  const words = ctx.state.analysis?.transcript.words ?? [];
  if (r === undefined) return h('li');
  const span = `${words[r.anchor.startWord]?.text ?? ''} … ${words[r.anchor.endWord]?.text ?? ''}`;
  const remove = () => {
    setRanges(ctx, {
      grade: req.grade,
      ranges: ranges.filter((_, j) => j !== req.index),
      description: 'Remove a span look',
    });
  };
  return listRow(
    [
      h('strong', { text: r.lutId }),
      h('span', { class: 'muted', text: span }),
      h('span', { class: 'mono', text: `${String(Math.round(r.strength * 100))}%` }),
    ],
    [iconButton({ icon: 'trash', label: `Remove look ${r.lutId}`, onClick: remove })],
  );
}

function rangesSection(ctx: InspectorCtx, grade: Grade | undefined): HTMLElement {
  const ranges = grade?.ranges ?? [];
  const lut = select(
    lutOptions(ctx).filter((o) => o.value !== 'neutral'),
    ctx.state.assets?.luts[0]?.id,
  );
  const strength = slider(1, 'Span look strength');
  const add = () => {
    const sel = anchorOrPlayhead(ctx);
    if (sel === undefined || lut.value === '') return;
    const next = [...ranges, { anchor: sel, lutId: lut.value, strength: strength.read() }];
    next.sort((a, b) => a.anchor.startWord - b.anchor.startWord);
    setRanges(ctx, { grade, ranges: next, description: `Look ${lut.value} on a span` });
  };
  return section(`Looks on spans (${String(ranges.length)})`, [
    selectionNote(ctx.state),
    field('LUT', lut),
    field('Strength', strength.node),
    textButton('Add look on selection', add, 'primary'),
    ranges.length === 0
      ? emptyNote(
          'Fades in 0.5 s before the first word and out after the last. Keep them 1 s apart.',
        )
      : h(
          'ul',
          { class: 'list' },
          ranges.map((_, index) => rangeRow(ctx, { grade, index })),
        ),
  ]);
}
