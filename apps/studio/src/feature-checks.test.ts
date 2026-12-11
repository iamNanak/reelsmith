import { AnalysisSchema, buildTimeline, parseEditPlan, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import analysisJson from '../../../docs/examples/billboard-analysis.json';
import planJson from '../../../docs/examples/billboard-plan.json';
import { gradeRows, type FoundClip } from './inspector/clips-model.js';
import { issueGroup, issueItem } from './issue-target.js';
import { misheardOf, misheardWords } from './misheard.js';
import { optionLines, withoutDefaults } from './render-options.js';
import { outputBeats, sourceBeats } from './timeline/beat-marks.js';

const analysis = AnalysisSchema.parse(analysisJson);
const parsed = parseEditPlan(planJson);
if (!parsed.ok) throw new Error('example plan must parse');
const plan: EditPlan = parsed.value;

const warn = (code: string, path: string, message = 'm') => ({
  severity: 'warning' as const,
  code,
  path,
  message,
});

describe('render options', () => {
  it('sends nothing for options that are off', () => {
    expect(
      withoutDefaults({
        enhanceAudio: 'off',
        emojis: 'off',
        transitions: 'none',
        autoColour: 'off',
        colourStrength: 0.4,
      }),
    ).toEqual({});
    expect(withoutDefaults({ autoColour: 'on', colourStrength: 0.4 })).toEqual({
      autoColour: 'on',
      colourStrength: 0.4,
    });
  });

  it('says each option in plain words', () => {
    const lines = optionLines({
      enhanceAudio: 'strong',
      censor: { mode: 'mute', words: ['darn'], defaultList: false },
      emojiOverrides: [{ word: 3, emoji: '🔥' }],
      transitions: 'auto',
      autoColour: 'on',
    });
    expect(lines).toEqual([
      'Voice cleaned strongly (noisy room)',
      'Muted: only your words + 1 of yours',
      'Emoji pops pinned only (1 set by hand)',
      'Transitions: chosen per cut',
      'Auto colour at 70%',
    ]);
    expect(optionLines({})).toEqual([]);
  });
});

describe('music beats', () => {
  const track = { id: 'lofi-warm-01', bpm: 120, firstBeatMs: 100, durationMs: 2000 };

  it('restarts a looped track’s grid each pass and stops a trimmed one', () => {
    expect(outputBeats(track, { fit: 'loop', reelMs: 3000 })).toEqual([
      100, 600, 1100, 1600, 2100, 2600,
    ]);
    expect(outputBeats(track, { fit: 'trim', reelMs: 3000 })).toEqual([100, 600, 1100, 1600]);
  });

  it('places beats at the source moment on screen, skipping cut time', () => {
    const timeline = buildTimeline(plan, analysis);
    const beats = sourceBeats({ plan, timeline, tracks: [track] });
    expect(beats.length).toBeGreaterThan(0);
    for (const ms of beats)
      expect(plan.cuts.some((c) => ms > c.range.startMs && ms < c.range.endMs)).toBe(false);
    expect(sourceBeats({ plan, timeline, tracks: [] })).toEqual([]);
  });
});

describe('problems', () => {
  it('reads the unsure names out of LIKELY_MISHEARD', () => {
    const issue = warn(
      'LIKELY_MISHEARD',
      'captions.replace',
      'Whisper was unsure: 12–13 "San Xing" (confidence 0.41; also said at 40); 7 "Vidu" (confidence 0.5).',
    );
    expect(misheardOf([issue])).toEqual([
      { startWord: 12, endWord: 13, text: 'San Xing' },
      { startWord: 7, endWord: 7, text: 'Vidu' },
    ]);
    expect([...misheardWords([issue])]).toEqual([12, 13, 7]);
  });

  it('groups talking-head limits and output checks, and links a whole-list path to its first item', () => {
    expect(issueGroup(warn('INSERTS_TOO_MANY', 'visuals'))).toBe('Talking-head limits');
    expect(issueGroup(warn('FACE_SHARE_LOW', 'visuals', 'Output QA: face hidden'))).toBe(
      'Output check',
    );
    expect(issueGroup(warn('OUTPUT_FROZEN', ''))).toBe('Output check');
    expect(issueGroup(warn('MUSIC_MISSING', 'audio.music'))).toBe('Plan');
    expect(issueItem({ plan, analysis }, warn('X', 'cuts'))?.key).toBe('cut:cut-um');
    expect(issueItem({ plan, analysis }, warn('X', 'cuts[1].range'))?.key).toBe('cut:cut-pause');
    expect(issueItem({ plan, analysis }, warn('X', ''))).toBeUndefined();
  });
});

describe('clips', () => {
  it('shows the five scored parts in order, a missing part as not scored', () => {
    const clip: FoundClip = {
      id: 'c0-9',
      startMs: 0,
      endMs: 30_000,
      text: 't',
      score: 77,
      grades: {
        hook: { grade: 'B+', reason: 'number first' },
        flow: { grade: 'A', reason: 'clean' },
      },
    };
    expect(gradeRows(clip).map((g) => `${g.part} ${g.grade}`)).toEqual([
      'Hook B+',
      'Flow A',
      'Value —',
      'Energy —',
      'Visual —',
    ]);
  });
});
