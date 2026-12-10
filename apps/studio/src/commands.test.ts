import { AnalysisSchema, buildTimeline, parseEditPlan, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import analysisJson from '../../../docs/examples/billboard-analysis.json';
import planJson from '../../../docs/examples/billboard-plan.json';
import {
  cutAtEdit,
  cutWordsEdit,
  emphasisEdit,
  featuredEdit,
  historyState,
  retimeEdit,
} from './commands.js';
import { outputToSource, sourceToOutput } from './player/time-map.js';
import { buildTrackItems, issueMatches, type TrackItem } from './timeline/tracks.js';

const analysis = AnalysisSchema.parse(analysisJson);
const words = analysis.transcript.words;
const parsed = parseEditPlan(planJson);
if (!parsed.ok) throw new Error('example plan must parse');
const plan: EditPlan = parsed.value;

function item(key: string): TrackItem {
  const found = buildTrackItems({ plan, analysis, issues: [] }).find((i) => i.key === key);
  if (found === undefined) throw new Error(`no item ${key}`);
  return found;
}

describe('track items', () => {
  it('builds one item per word, cut, emphasis, featured word and music', () => {
    const items = buildTrackItems({ plan, analysis, issues: [] });
    const count = (track: string) => items.filter((i) => i.track === track).length;
    expect(count('words')).toBe(words.length);
    expect(count('cuts')).toBe(2);
    expect(count('captions')).toBe(2);
    expect(count('featured')).toBe(3);
    expect(count('music')).toBe(1);
    expect(item('feat:f-store').range).toEqual({ startMs: 2350, endMs: 2750 });
  });

  it('attaches an issue to the item its path points into', () => {
    const issue = {
      severity: 'error' as const,
      code: 'X',
      path: 'cuts[1].range.endMs',
      message: 'm',
    };
    const items = buildTrackItems({ plan, analysis, issues: [issue] });
    expect(items.find((i) => i.key === 'cut:cut-pause')?.issues).toEqual([issue]);
    expect(items.find((i) => i.key === 'cut:cut-um')?.issues).toEqual([]);
    expect(issueMatches('cuts[10]', 'cuts[1]')).toBe(false);
  });
});

describe('commands', () => {
  it('cuts selected words, and keeps them again when a cut covers them', () => {
    const add = cutWordsEdit(plan, words, { startWord: 3, endWord: 4 });
    expect(add?.commands).toEqual([
      {
        op: 'add_cut',
        cut: { id: 'cut-1', range: { startMs: 1250, endMs: 1800 }, reason: 'manual' },
      },
    ]);
    expect(cutWordsEdit(plan, words, { startWord: 8, endWord: 8 })?.commands).toEqual([
      { op: 'remove_cut', id: 'cut-um' },
    ]);
    expect(cutAtEdit(plan, words, 1300)?.description).toBe('Cut "this"');
  });

  it('toggles emphasis and featured words', () => {
    expect(emphasisEdit(plan, words, 10).commands).toEqual([
      { op: 'set_caption_emphasis', word: 10, emphasized: false },
    ]);
    const feature = featuredEdit(plan, words, { startWord: 5, endWord: 5 });
    expect(feature.commands[0]?.['value']).toHaveLength(4);
    const unfeature = featuredEdit(plan, words, { startWord: 7, endWord: 7 });
    expect(unfeature.commands[0]?.['value']).toHaveLength(2);
  });

  it('turns a drag into retime_cut or an anchor change', () => {
    const range = { startMs: 2800, endMs: 3500 };
    expect(retimeEdit({ plan, words, item: item('cut:cut-um'), range })?.commands).toEqual([
      { op: 'retime_cut', id: 'cut-um', range },
    ]);
    const moved = retimeEdit({
      plan,
      words,
      item: item('feat:f-store'),
      range: { startMs: 1800, endMs: 2780 },
    });
    const value = moved?.commands[0]?.['value'] as { anchor: unknown }[];
    expect(value[1]?.anchor).toEqual({ startWord: 5, endWord: 7 });
  });

  it('reads undo and redo availability from the history', () => {
    expect(historyState(['  0. original (a)', '  1. cut (b)  ← current'])).toEqual({
      canUndo: true,
      canRedo: false,
    });
    expect(historyState(['  0. original (a)  ← current', '  1. cut (b)'])).toEqual({
      canUndo: false,
      canRedo: true,
    });
    expect(historyState([])).toEqual({ canUndo: false, canRedo: false });
  });
});

describe('time map', () => {
  const { segments } = buildTimeline(plan, analysis);

  it('maps output time to source time across cuts and back', () => {
    const afterUm = sourceToOutput(segments, 3600);
    expect(outputToSource(segments, afterUm)).toBe(3600);
    expect(outputToSource(segments, 0)).toBe(segments[0]?.sourceStartMs);
  });

  it('maps a source time inside a cut to where the output resumes', () => {
    expect(sourceToOutput(segments, 3100)).toBe(sourceToOutput(segments, 3450));
  });
});
