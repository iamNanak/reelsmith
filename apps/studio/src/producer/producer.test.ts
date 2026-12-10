import { AnalysisSchema, parseEditPlan, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import analysisJson from '../../../../docs/examples/billboard-analysis.json';
import planJson from '../../../../docs/examples/billboard-plan.json';
import { commentAnchor } from './comment-anchor.js';
import { describeProfile, moveItem, parseVocabulary, vocabularyText } from './pure.js';

const analysis = AnalysisSchema.parse(analysisJson);
const parsed = parseEditPlan(planJson);
if (!parsed.ok) throw new Error('example plan must parse');
const plan: EditPlan = parsed.value;

describe('comment anchor', () => {
  it('is the selected words, named by their text', () => {
    const anchor = commentAnchor({ plan, analysis, selection: { startWord: 5, endWord: 7 } }, 0);
    expect(anchor).toEqual({
      target: { kind: 'words', startWord: 5, endWord: 7 },
      about: '“running a store.”',
      key: 'word:5',
    });
  });

  it('prefers the selected timeline item, with its plan path and time', () => {
    const anchor = commentAnchor(
      { plan, analysis, selection: { startWord: 0, endWord: 0 }, selectedItem: 'cut:cut-pause' },
      0,
    );
    expect(anchor?.target).toEqual({ kind: 'item', path: 'cuts[1]', startMs: 5150, endMs: 6650 });
    expect(anchor?.about).toMatch(/^Cut /);
  });

  it('turns a caption emphasis into its word, and falls back to the word at the playhead', () => {
    const emphasis = commentAnchor({ plan, analysis, selectedItem: 'emph:10' }, 0);
    expect(emphasis?.target).toEqual({ kind: 'words', startWord: 10, endWord: 10 });
    expect(commentAnchor({ plan, analysis }, 4300)?.target).toEqual({
      kind: 'words',
      startWord: 11,
      endWord: 11,
    });
  });
});

describe('producer helpers', () => {
  it('moves a clip up or down, and not past the ends', () => {
    expect(moveItem(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(moveItem(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
  });

  it('reads vocabulary lines "heard = written" and writes them back', () => {
    const entries = parseVocabulary('reel smith = Reelsmith\nno equals\n = x\nA = B = C');
    expect(entries).toEqual([
      { from: 'reel smith', to: 'Reelsmith' },
      { from: 'A', to: 'B = C' },
    ]);
    expect(vocabularyText(entries)).toBe('reel smith = Reelsmith\nA = B = C');
  });

  it('describes a learned style in plain words', () => {
    const rows = describeProfile({
      version: 1,
      id: 'p',
      name: 'Ref',
      reels: 3,
      cuts: { perMinute: 18.25, medianShotMs: 2400 },
      captions: { yFraction: 0.72, case: 'upper', wordsPerLine: 1 },
      music: { present: true, bpm: 124.4 },
    });
    expect(rows).toEqual([
      { label: 'Pacing', value: '18.3 cuts a minute, a shot every 2.4 s' },
      { label: 'Captions', value: 'UPPERCASE, lower third, one word at a time' },
      { label: 'Music', value: 'music under speech, about 124 bpm (upbeat)' },
    ]);
  });
});
