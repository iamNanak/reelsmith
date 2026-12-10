// What the timeline does on click and drag: select words (with a word menu), select items,
// retime with revise, and jump to the item a problem points at.
import type { PlanIssue, TimeRange } from '@reelsmith/schema';
import { applyEdit } from './actions.js';
import { cutWordsEdit, emphasisEdit, featuredEdit, retimeEdit } from './commands.js';
import type { Player } from './player/player.js';
import type { StudioState, Store, TabId } from './store.js';
import { buildTrackItems, issueMatches, type TrackId, type TrackItem } from './timeline/tracks.js';
import { h } from './ui/dom.js';
import { menuItem, openPopover } from './ui/popover.js';
import { commentOnSelection } from './producer/comment-box.js';

const TAB_FOR: Readonly<Record<TrackId, TabId>> = {
  words: 'edit',
  cuts: 'edit',
  captions: 'text',
  featured: 'featured',
  hook: 'featured',
  camera: 'camera',
  grade: 'look',
  visuals: 'visuals',
  music: 'audio',
  sfx: 'audio',
};

export async function retime(store: Store, item: TrackItem, range: TimeRange): Promise<boolean> {
  const { plan, analysis } = store.get();
  if (plan === undefined || analysis === undefined) return false;
  return applyEdit(store, retimeEdit({ plan, words: analysis.transcript.words, item, range }));
}

function extend(state: StudioState, word: number, shift: boolean) {
  const sel = state.selection;
  if (!shift || sel === undefined) return { startWord: word, endWord: word };
  return { startWord: Math.min(sel.startWord, word), endWord: Math.max(sel.endWord, word) };
}

export function onItemClick(req: {
  store: Store;
  player: Player;
  item: TrackItem;
  event: PointerEvent;
  node: HTMLElement;
}): void {
  const { store, item } = req;
  if (item.track !== 'words') {
    store.set({ selectedItem: item.key, tab: TAB_FOR[item.track] });
    req.player.seekSource(item.range.startMs);
    openItemMenu(store, req.node.isConnected ? req.node : undefined, item);
    return;
  }
  const word = Number(item.key.split(':')[1]);
  const selection = extend(store.get(), word, req.event.shiftKey);
  store.set({ selection, selectedItem: undefined });
  req.player.seekSource(item.range.startMs);
  const anchor = req.node.isConnected
    ? req.node
    : document.querySelector<HTMLElement>(`[data-key="${item.key}"]`);
  if (anchor !== null) openWordMenu(store, anchor);
}

function openWordMenu(store: Store, anchor: HTMLElement): void {
  const { plan, analysis, selection } = store.get();
  if (plan === undefined || analysis === undefined || selection === undefined) return;
  const words = analysis.transcript.words;
  const text = words
    .slice(selection.startWord, selection.endWord + 1)
    .map((w) => w.text)
    .join(' ');
  const covered = plan.cuts.some(
    (c) =>
      (words[selection.startWord]?.range.startMs ?? 0) >= c.range.startMs &&
      (words[selection.endWord]?.range.endMs ?? 0) <= c.range.endMs,
  );
  openPopover(
    anchor,
    [
      h('p', { class: 'menu-title', text: `“${text}”` }),
      menuItem(
        covered ? 'Keep (remove the cut)' : 'Cut',
        () => void applyEdit(store, cutWordsEdit(plan, words, selection)),
        'S',
      ),
      menuItem(
        plan.captions.emphasis.includes(selection.startWord) ? 'Remove emphasis' : 'Emphasise',
        () => void applyEdit(store, emphasisEdit(plan, words, selection.startWord)),
      ),
      menuItem(
        'Feature / unfeature',
        () => void applyEdit(store, featuredEdit(plan, words, selection)),
      ),
      menuItem('More caption options…', () => {
        store.set({ tab: 'text' });
      }),
      commentItem(store, 0),
    ],
    'Word actions',
  );
}

function commentItem(store: Store, atMs: number): HTMLButtonElement {
  return menuItem(
    'Comment…',
    () => {
      commentOnSelection(store, atMs);
    },
    'C',
  );
}

function openItemMenu(store: Store, anchor: HTMLElement | undefined, item: TrackItem): void {
  const node =
    anchor ?? document.querySelector<HTMLElement>(`[data-key="${CSS.escape(item.key)}"]`);
  if (node === null) return;
  openPopover(
    node,
    [h('p', { class: 'menu-title', text: item.label }), commentItem(store, item.range.startMs)],
    'Item actions',
  );
}

/** Selects the timeline item a problem's path points into and opens its tab. */
export function pickIssue(store: Store, issue: PlanIssue): void {
  const { plan, analysis } = store.get();
  if (plan === undefined || analysis === undefined) return;
  const items = buildTrackItems({ plan, analysis, issues: [] });
  const item = items.find((i) => i.track !== 'words' && issueMatches(issue.path, i.path));
  if (item === undefined) return;
  store.set({ selectedItem: item.key, tab: TAB_FOR[item.track] });
  document
    .querySelector(`[data-key="${CSS.escape(item.key)}"]`)
    ?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
}
