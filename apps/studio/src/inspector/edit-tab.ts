// Edit / Cut: cut the selection or the word at the playhead, restore suggested cuts, and change
// or remove each cut (retime by dragging its edges on the timeline).
import type { Cut } from '@reelsmith/schema';
import { cutAtEdit, cutWordsEdit, type Command } from '../commands.js';
import { h, section, select } from '../ui/dom.js';
import { iconButton, textButton } from '../ui/icons.js';
import {
  anchorOrPlayhead,
  emptyNote,
  listRow,
  rangeText,
  selectionNote,
  type InspectorCtx,
} from './context.js';
import { retakeSections } from './edit-retakes.js';

const REASONS = ['dead-air', 'filler', 'retake', 'manual'] as const;

export function editTab(ctx: InspectorCtx): HTMLElement[] {
  const { plan, analysis } = ctx.state;
  if (plan === undefined || analysis === undefined) return [];
  const words = analysis.transcript.words;
  return [
    section('Cut', [
      selectionNote(ctx.state),
      h('div', { class: 'btn-row' }, [
        textButton(
          'Cut / keep selection',
          () => {
            const sel = anchorOrPlayhead(ctx);
            if (sel !== undefined) void ctx.edit(cutWordsEdit(plan, words, sel));
          },
          'primary',
        ),
        textButton(
          'Cut at playhead (S)',
          () => void ctx.edit(cutAtEdit(plan, words, ctx.playheadMs())),
        ),
      ]),
      textButton('Restore suggested cuts', () => void ctx.edit(restoreSuggested(ctx))),
    ]),
    ...retakeSections(ctx),
    section(`Cuts (${String(plan.cuts.length)})`, [
      plan.cuts.length === 0
        ? emptyNote('No cuts yet.')
        : h(
            'ul',
            { class: 'list' },
            plan.cuts.map((cut) => cutRow(ctx, cut)),
          ),
    ]),
  ];
}

function cutRow(ctx: InspectorCtx, cut: Cut): HTMLElement {
  const reason = select(
    REASONS.map((r) => ({ value: r, label: r })),
    cut.reason,
  );
  reason.setAttribute('aria-label', `Reason for ${cut.id}`);
  reason.addEventListener('change', () => {
    const commands: Command[] = [
      { op: 'remove_cut', id: cut.id },
      { op: 'add_cut', cut: { ...cut, reason: reason.value } },
    ];
    void ctx.edit({ commands, description: `Mark ${cut.id} as ${reason.value}` });
  });
  return listRow(
    [
      h('strong', { text: cut.id }),
      h('span', { class: 'mono', text: rangeText(cut.range) }),
      reason,
    ],
    [
      iconButton({
        icon: 'trash',
        label: `Remove ${cut.id}`,
        onClick: () =>
          void ctx.edit({
            commands: [{ op: 'remove_cut', id: cut.id }],
            description: `Remove ${cut.id}`,
          }),
      }),
    ],
  );
}

/** The analysis's suggested cuts that no current cut overlaps. */
function restoreSuggested(ctx: InspectorCtx) {
  const { plan, analysis } = ctx.state;
  if (plan === undefined || analysis === undefined) return undefined;
  const taken = new Set(plan.cuts.map((c) => c.id));
  const overlaps = (a: Cut) =>
    plan.cuts.some((c) => a.range.startMs < c.range.endMs && c.range.startMs < a.range.endMs);
  const missing = analysis.suggestedCuts.filter((cut) => !taken.has(cut.id) && !overlaps(cut));
  if (missing.length === 0) return undefined;
  return {
    commands: missing.map((cut) => ({ op: 'add_cut', cut })),
    description: `Restore ${String(missing.length)} suggested cut(s)`,
  };
}
