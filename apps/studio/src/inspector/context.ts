// What every inspector panel gets: the state and the ways to change the plan.
import type { EditPlan } from '@reelsmith/schema';
import type { Command, Edit } from '../commands.js';
import type { Anchor } from '../plan-slots.js';
import type { StudioState, Store } from '../store.js';
import { h } from '../ui/dom.js';

export interface InspectorCtx {
  readonly state: StudioState;
  readonly store: Store;
  edit(edit: Edit | undefined): Promise<boolean>;
  replace(change: (plan: EditPlan) => EditPlan, label: string): Promise<void>;
  playheadMs(): number;
  startRender(): void;
  renderAgain(): void;
}

export function one(op: string, fields: Record<string, unknown>, description: string): Edit {
  const command: Command = { op, ...fields };
  return { commands: [command], description };
}

export function selectionText(state: StudioState): string | undefined {
  const sel = state.selection;
  const words = state.analysis?.transcript.words;
  if (sel === undefined || words === undefined) return undefined;
  return words
    .slice(sel.startWord, sel.endWord + 1)
    .map((w) => w.text)
    .join(' ');
}

/** The selected words, or the word under the playhead when nothing is selected. */
export function anchorOrPlayhead(ctx: InspectorCtx): Anchor | undefined {
  if (ctx.state.selection !== undefined) return ctx.state.selection;
  const words = ctx.state.analysis?.transcript.words ?? [];
  const ms = ctx.playheadMs();
  const i = words.findIndex((w) => w.range.endMs >= ms);
  return i < 0 ? undefined : { startWord: i, endWord: i };
}

export function selectionNote(state: StudioState): HTMLElement {
  const text = selectionText(state);
  return h('p', {
    class: text === undefined ? 'hint' : 'selection-note',
    text:
      text === undefined
        ? 'Select words in the timeline (Shift-click to extend); without a selection the word under the playhead is used.'
        : `Selected: “${text}”`,
  });
}

export function emptyNote(text: string): HTMLElement {
  return h('p', { class: 'hint', text });
}

export function rangeText(range: { startMs: number; endMs: number }): string {
  return `${(range.startMs / 1000).toFixed(2)}–${(range.endMs / 1000).toFixed(2)} s`;
}

export function listRow(
  children: readonly (Node | string)[],
  actions: readonly HTMLElement[],
): HTMLElement {
  return h('li', { class: 'list-row' }, [
    h('div', { class: 'list-main' }, children),
    h('div', { class: 'list-actions' }, actions),
  ]);
}

export function checkbox(
  label: string,
  checked: boolean,
  onChange: (checked: boolean) => void,
): HTMLElement {
  const box = h('input', { type: 'checkbox', class: 'check' });
  box.checked = checked;
  box.addEventListener('change', () => {
    onChange(box.checked);
  });
  return h('label', { class: 'check-row' }, [box, h('span', { text: label })]);
}

export function numberValue(input: HTMLInputElement): number | undefined {
  return input.value.trim() === '' ? undefined : Number(input.value);
}
