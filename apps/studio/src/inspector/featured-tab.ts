// Featured words (the style's big words) and the hook card (hook-section.ts).
import { featuredEdit } from '../commands.js';
import { featuredOf, type FeaturedEntry } from '../plan-slots.js';
import { h, input, section } from '../ui/dom.js';
import { iconButton, textButton } from '../ui/icons.js';
import {
  anchorOrPlayhead,
  emptyNote,
  listRow,
  one,
  selectionNote,
  type InspectorCtx,
} from './context.js';
import { hookSection } from './hook-section.js';

export function featuredTab(ctx: InspectorCtx): HTMLElement[] {
  const { plan, analysis } = ctx.state;
  if (plan === undefined || analysis === undefined) return [];
  const featured = featuredOf(plan);
  const toggle = () => {
    const sel = anchorOrPlayhead(ctx);
    if (sel !== undefined) void ctx.edit(featuredEdit(plan, analysis.transcript.words, sel));
  };
  return [
    section(`Featured words (${String(featured.length)})`, [
      selectionNote(ctx.state),
      textButton('Feature / unfeature selection', toggle, 'primary'),
      featured.length === 0
        ? emptyNote('No featured words.')
        : h(
            'ul',
            { class: 'list' },
            featured.map((f) => featuredRow(ctx, f, featured)),
          ),
    ]),
    hookSection(ctx),
  ];
}

function featuredRow(
  ctx: InspectorCtx,
  entry: FeaturedEntry,
  all: readonly FeaturedEntry[],
): HTMLElement {
  const words = ctx.state.analysis?.transcript.words ?? [];
  const spoken = words
    .slice(entry.anchor.startWord, entry.anchor.endWord + 1)
    .map((w) => w.text)
    .join(' ');
  const text = input({
    placeholder: 'Shown text (≤ 16)',
    value: entry.text ?? '',
    maxlength: 16,
    'aria-label': `Text for ${spoken}`,
  });
  text.addEventListener('change', () => {
    const value = all.map((f) => (f.id !== entry.id ? f : withText(f, text.value.trim())));
    void ctx.edit(
      one('set_style_slot', { slot: 'featured', value }, `Featured text for “${spoken}”`),
    );
  });
  const remove = () => {
    const value = all.filter((f) => f.id !== entry.id);
    void ctx.edit(one('set_style_slot', { slot: 'featured', value }, `Unfeature “${spoken}”`));
  };
  return listRow(
    [h('strong', { text: spoken }), text],
    [iconButton({ icon: 'trash', label: `Unfeature ${spoken}`, onClick: remove })],
  );
}

function withText(entry: FeaturedEntry, text: string): FeaturedEntry {
  if (text === '') return { id: entry.id, anchor: entry.anchor };
  return { ...entry, text };
}
