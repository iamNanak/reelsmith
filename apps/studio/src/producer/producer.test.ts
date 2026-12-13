import { AnalysisSchema, parseEditPlan, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import analysisJson from '../../../../docs/examples/billboard-analysis.json';
import planJson from '../../../../docs/examples/billboard-plan.json';
import { commentAnchor } from './comment-anchor.js';
import {
  describeProfile,
  moveItem,
  parseVocabulary,
  placeCommentBox,
  refusalSentence,
  vocabularyText,
  versionName,
} from './pure.js';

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

describe('comment box', () => {
  const viewport = { width: 1600, height: 1000 };
  const size = { width: 360, height: 200 };
  const video = { left: 610, top: 60, width: 290, height: 500 };

  it('sits above its anchor, centred, when that keeps the video clear', () => {
    const anchor = { left: 200, top: 700, width: 40, height: 20 };
    expect(placeCommentBox({ anchor, size, viewport, avoid: video })).toEqual({
      left: 40,
      top: 490,
    });
  });

  it('moves beside the video when it would cover it', () => {
    const anchor = { left: 740, top: 700, width: 40, height: 20 };
    expect(placeCommentBox({ anchor, size, viewport, avoid: video })).toEqual({
      left: 912,
      top: 490,
    });
    const narrow = { width: 1100, height: 1000 };
    expect(placeCommentBox({ anchor, size, viewport: narrow, avoid: video })).toEqual({
      left: 238,
      top: 490,
    });
  });

  it('says a refusal in one plain sentence from the errors only, the rest in details', () => {
    const refusal = refusalSentence([
      { severity: 'warning', code: 'LIKELY_MISHEARD', message: 'Whisper was unsure.' },
      {
        severity: 'error',
        code: 'UNKNOWN_KEY',
        message: '"kind" is not a field this style accepts.',
      },
      { severity: 'warning', code: 'CUT_TOO_TIGHT', message: 'Cut ends 10 ms from a word.' },
    ]);
    expect(refusal).toEqual({
      sentence: 'Not applied: this style does not take that kind of change.',
      details: ['"kind" is not a field this style accepts.'],
    });
    expect(
      refusalSentence([{ severity: 'error', code: 'X', message: 'Odd thing.' }]).sentence,
    ).toBe('Not applied: Odd thing.');
  });
});

describe('versionName', () => {
  it('uses the typed name, trimmed', () => {
    expect(versionName('  punchy cut ', 3)).toBe('punchy cut');
  });

  it('an empty or blank name becomes "Version N", N after the saved ones', () => {
    expect(versionName('', 0)).toBe('Version 1');
    expect(versionName('   ', 2)).toBe('Version 3');
  });
});
