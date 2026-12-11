// What a comment is about, from the studio's selection: the selected timeline item (a caption
// emphasis, a graphic, a cut, a sound…) or the selected words, or the word under the playhead.
import type { Analysis, EditPlan } from '@reelsmith/schema';
import { buildTrackItems } from '../timeline/tracks.js';
import type { CommentTarget } from './producer-api.js';

export interface CommentAnchor {
  readonly target: CommentTarget;
  /** How the thread names it: “a store”, Visual counter, Cut 1.25–1.80 s. */
  readonly about: string;
  /** The timeline node the comment box grows from. */
  readonly key: string;
}

interface Selection {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly selection?: { readonly startWord: number; readonly endWord: number } | undefined;
  readonly selectedItem?: string | undefined;
}

const TRACK_NAMES: Readonly<Record<string, string>> = {
  cuts: 'Cut',
  captions: 'Emphasis',
  featured: 'Featured',
  hook: 'Hook card',
  camera: 'Camera move',
  grade: 'Look',
  visuals: 'Visual',
  music: 'Music',
  sfx: 'Sound',
};

function itemAnchor(sel: Selection): CommentAnchor | undefined {
  const items = buildTrackItems({ plan: sel.plan, analysis: sel.analysis, issues: [] });
  const item = items.find((i) => i.key === sel.selectedItem);
  if (item === undefined || item.track === 'words') return undefined;
  if (item.track === 'captions') {
    const word = Number(item.key.split(':')[1]);
    return wordsAnchor(sel, { startWord: word, endWord: word });
  }
  const { startMs, endMs } = item.range;
  return {
    target: { kind: 'item', path: item.path, startMs, endMs },
    about: `${TRACK_NAMES[item.track] ?? item.track} “${item.label}”`,
    key: item.key,
  };
}

function wordsAnchor(
  sel: Selection,
  span: { startWord: number; endWord: number },
): CommentAnchor | undefined {
  const words = sel.analysis.transcript.words;
  if (words[span.startWord] === undefined || words[span.endWord] === undefined) return undefined;
  const text = words
    .slice(span.startWord, span.endWord + 1)
    .map((w) => w.text)
    .join(' ');
  return {
    target: { kind: 'words', ...span },
    about: `“${text.length > 48 ? `${text.slice(0, 47)}…` : text}”`,
    key: `word:${String(span.startWord)}`,
  };
}

/** The selected item wins over selected words; with neither, the word at `playheadMs`. */
export function commentAnchor(sel: Selection, playheadMs: number): CommentAnchor | undefined {
  if (sel.selectedItem !== undefined) {
    const item = itemAnchor(sel);
    if (item !== undefined) return item;
  }
  if (sel.selection !== undefined) return wordsAnchor(sel, sel.selection);
  const i = sel.analysis.transcript.words.findIndex((w) => w.range.endMs >= playheadMs);
  return i < 0 ? undefined : wordsAnchor(sel, { startWord: i, endWord: i });
}
