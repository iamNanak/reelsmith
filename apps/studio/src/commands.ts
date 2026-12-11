// UI intents → revise commands (the MCP `revise` ops). Pure: the bridge does the editing.
import type { Analysis, EditPlan, TimeRange } from '@reelsmith/schema';
import { rangeToAnchor, wordAt } from './timeline/drag.js';
import type { TrackItem } from './timeline/tracks.js';
import { featuredOf, hookOf, nextId, type Anchor } from './plan-slots.js';

export type Command = { readonly op: string } & Record<string, unknown>;

export interface Edit {
  readonly commands: readonly Command[];
  readonly description: string;
}

type Words = Analysis['transcript']['words'];

function wordsText(words: Words, anchor: Anchor): string {
  return words
    .slice(anchor.startWord, anchor.endWord + 1)
    .map((w) => w.text)
    .join(' ');
}

/** Cuts the selected words; if a cut already covers exactly them, removes it instead. */
export function cutWordsEdit(plan: EditPlan, words: Words, sel: Anchor): Edit | undefined {
  const first = words[sel.startWord];
  const last = words[sel.endWord];
  if (first === undefined || last === undefined) return undefined;
  const range = { startMs: first.range.startMs, endMs: last.range.endMs };
  const text = wordsText(words, sel);
  const covering = plan.cuts.find(
    (c) => c.range.startMs <= range.startMs && c.range.endMs >= range.endMs,
  );
  if (covering !== undefined) {
    return { commands: [{ op: 'remove_cut', id: covering.id }], description: `Keep "${text}"` };
  }
  const id = nextId(
    'cut',
    plan.cuts.map((c) => c.id),
  );
  const cut = { id, range, reason: 'manual' };
  return { commands: [{ op: 'add_cut', cut }], description: `Cut "${text}"` };
}

/** S: cut the word under the playhead. */
export function cutAtEdit(plan: EditPlan, words: Words, sourceMs: number): Edit | undefined {
  const i = wordAt(sourceMs, words);
  return i === undefined ? undefined : cutWordsEdit(plan, words, { startWord: i, endWord: i });
}

export function emphasisEdit(plan: EditPlan, words: Words, word: number): Edit {
  const emphasized = !plan.captions.emphasis.includes(word);
  const verb = emphasized ? 'Emphasise' : 'Stop emphasising';
  return {
    commands: [{ op: 'set_caption_emphasis', word, emphasized }],
    description: `${verb} "${words[word]?.text ?? String(word)}"`,
  };
}

/** Adds the selection as a featured word, or removes the featured entry that starts there. */
export function featuredEdit(plan: EditPlan, words: Words, sel: Anchor): Edit {
  const featured = featuredOf(plan);
  const text = wordsText(words, sel);
  const existing = featured.find((f) => f.anchor.startWord === sel.startWord);
  if (existing !== undefined) {
    const value = featured.filter((f) => f !== existing);
    return {
      commands: [{ op: 'set_style_slot', slot: 'featured', value }],
      description: `Unfeature "${text}"`,
    };
  }
  const id = nextId(
    'f',
    featured.map((f) => f.id),
  );
  const value = [...featured, { id, anchor: sel }].sort(
    (a, b) => a.anchor.startWord - b.anchor.startWord,
  );
  return {
    commands: [{ op: 'set_style_slot', slot: 'featured', value }],
    description: `Feature "${text}"`,
  };
}

function pathIndex(path: string): number {
  const match = /\[(\d+)\]$/.exec(path);
  return match === null ? -1 : Number(match[1]);
}

interface Retime {
  readonly plan: EditPlan;
  readonly words: Words;
  readonly item: TrackItem;
  readonly range: TimeRange;
}

/** The command for a drag that ended: the item keeps its id, only its timing changes. */
export function retimeEdit(req: Retime): Edit | undefined {
  const { item } = req;
  const at = pathIndex(item.path);
  const command = retimeCommands(req, at);
  return command === undefined
    ? undefined
    : { commands: command, description: `Retime ${item.track} "${item.label}"` };
}

function retimeCommands(req: Retime, at: number): Command[] | undefined {
  const { plan, item, range } = req;
  if (item.path.startsWith('cuts[')) {
    const cut = plan.cuts[at];
    return cut === undefined ? undefined : [{ op: 'retime_cut', id: cut.id, range }];
  }
  if (item.path.startsWith('camera.moves[')) {
    const move = plan.camera?.moves[at];
    return move === undefined
      ? undefined
      : [
          { op: 'remove_camera_move', id: move.id },
          { op: 'add_camera_move', move: { ...move, range } },
        ];
  }
  if (item.path.startsWith('audio.sfx[')) {
    const sfx = plan.audio.sfx?.[at];
    return sfx === undefined
      ? undefined
      : [
          { op: 'remove_sfx', id: sfx.id },
          { op: 'add_sfx', sfx: { ...sfx, atMs: range.startMs } },
        ];
  }
  const anchor = rangeToAnchor(range, req.words);
  return anchor === undefined ? undefined : anchorCommands({ plan, path: item.path, at, anchor });
}

function anchorCommands(req: {
  plan: EditPlan;
  path: string;
  at: number;
  anchor: Anchor;
}): Command[] | undefined {
  const { plan, path, at, anchor } = req;
  if (path.startsWith('style.slots.featured[')) {
    const value = featuredOf(plan).map((f, i) => (i === at ? { ...f, anchor } : f));
    return [{ op: 'set_style_slot', slot: 'featured', value }];
  }
  const hook = hookOf(plan);
  if (path === 'style.slots.hook' && hook !== undefined) {
    return [{ op: 'set_style_slot', slot: 'hook', value: { ...hook, untilWord: anchor.endWord } }];
  }
  const grade = plan.grade;
  if (path.startsWith('grade.ranges[') && grade !== undefined) {
    const ranges = (grade.ranges ?? []).map((r, i) => (i === at ? { ...r, anchor } : r));
    return [{ op: 'set_grade', grade: { ...grade, ranges } }];
  }
  const visual = plan.visuals?.[at];
  if (path.startsWith('visuals[') && visual !== undefined) {
    return [{ op: 'update_visual', id: visual.id, changes: { anchor } }];
  }
  return undefined;
}

/** Undo/redo availability from the history lines revise returns ("  2. … ← current"). */
export function historyState(lines: readonly string[]): { canUndo: boolean; canRedo: boolean } {
  const current = lines.findIndex((line) => line.includes('← current'));
  if (current < 0) return { canUndo: false, canRedo: false };
  return { canUndo: current > 0, canRedo: current < lines.length - 1 };
}
