import {
  ACCENT_SCALES,
  buildTimeline,
  checkPlanAgainstAnalysis,
  isAccentKind,
  parseEditPlan,
  toOutputMs,
  type Analysis,
  type CameraMove,
  type EditPlan,
  type TranscriptWord,
} from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { exampleAnalysis } from '../../test/fixtures.js';
import { applyAutoMotion, autoMotion, isAutoId } from './auto-motion.js';
import { isNumberWord } from './word-kinds.js';
import { MOTION_INTENSITIES, type MotionIntensity } from './auto-motion-profile.js';

const SCRIPT =
  'A 100-minute film just opened across China, not one actor was on set. It is called Sanxingdui, a film from Bona. Because the big screen is brutal. Even Vidu leans on 15 references. Consistency is still the fight. Every frame needs the same face, the same light. Send this to a friend who thinks it is solved.';

/** Words 700 ms apart, so the script runs about 40 s. */
function words(): TranscriptWord[] {
  return SCRIPT.split(' ').map((text, i) => {
    const startMs = i * 700;
    return { i, text, range: { startMs, endMs: startMs + 600 }, confidence: 0.98, filler: false };
  });
}

const WORDS = words();
const DURATION = WORDS.length * 700;
const base = exampleAnalysis();
const ANALYSIS: Analysis = {
  ...base,
  media: { ...base.media, durationMs: DURATION },
  transcript: { ...base.transcript, words: WORDS },
};

function plan(over: Record<string, unknown> = {}): EditPlan {
  const parsed = parseEditPlan({
    version: 1,
    source: { kind: 'clip', path: ANALYSIS.media.path, analysisId: ANALYSIS.id },
    canvases: ['9:16'],
    style: { id: 'mural', slots: { featured: [cue('f-100', 1), cue('f-15', 37)] } },
    captions: { enabled: true, emphasis: [1, 26, 37, 43] },
    ...over,
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
  return parsed.value;
}

function cue(id: string, word: number) {
  return { id, anchor: { startWord: word, endWord: word } };
}

const SOUNDS = ['whoosh', 'pop'];

function run(p: EditPlan, intensity: MotionIntensity = 'normal', sounds = SOUNDS): EditPlan {
  return applyAutoMotion({ plan: p, analysis: ANALYSIS, intensity, sounds });
}

const moves = (p: EditPlan): CameraMove[] => p.camera?.moves ?? [];
const bases = (p: EditPlan) => moves(p).filter((m) => !isAccentKind(m.kind));
const accents = (p: EditPlan) => moves(p).filter((m) => isAccentKind(m.kind));

/** The longest stretch of the reel with no base move on, in output ms. */
function longestStill(p: EditPlan): number {
  const timeline = buildTimeline(p, ANALYSIS);
  const covered = bases(p)
    .map((m) => [
      toOutputMs(timeline, m.range.startMs) ?? 0,
      toOutputMs(timeline, m.range.endMs) ?? 0,
    ])
    .sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
  let reach = 0;
  let longest = 0;
  for (const [start = 0, end = 0] of covered) {
    longest = Math.max(longest, start - reach);
    reach = Math.max(reach, end);
  }
  return Math.max(longest, timeline.durationMs - reach);
}

describe('auto motion', () => {
  it('fills the reel with punch-ins and zooms in turn, never still for more than a beat', () => {
    const out = run(plan());
    const kinds = bases(out).map((m) => m.kind);
    expect(kinds.length).toBeGreaterThanOrEqual(6);
    expect(kinds.slice(0, 4)).toEqual(['punch-in', 'zoom', 'punch-in', 'zoom']);
    expect(longestStill(plan())).toBe(DURATION);
    expect(longestStill(out)).toBeLessThanOrEqual(6000);
  });

  it('adds no error or warning to the plan, at every intensity', () => {
    const cut = { id: 'c1', range: { startMs: 8900, endMs: 10_400 }, reason: 'dead-air' };
    const p = plan({ cuts: [cut] });
    const codes = (q: EditPlan) => checkPlanAgainstAnalysis(q, ANALYSIS).map((i) => i.code);
    for (const intensity of MOTION_INTENSITIES) {
      expect(codes(run(p, intensity)), intensity).toEqual(codes(p));
    }
  });

  it('puts at most three accents in the plan, a second apart, on featured and stressed words', () => {
    const out = run(plan(), 'punchy');
    const found = accents(out);
    expect(found.length).toBeGreaterThan(0);
    expect(found.length).toBeLessThanOrEqual(3);
    const starts = found.map((m) => m.range.startMs);
    starts.slice(1).forEach((ms, k) => {
      expect(ms - (starts[k] ?? 0)).toBeGreaterThanOrEqual(1000);
    });
    const picked = found.map((m) => WORDS.find((w) => w.range.startMs === m.range.startMs));
    const worthy = (w?: TranscriptWord) =>
      [1, 26, 37, 43].includes(w?.i ?? -1) || isNumberWord(w?.text ?? '');
    expect(picked.every(worthy), picked.map((w) => w?.text).join()).toBe(true);
    for (const m of found) {
      const kind = m.kind as 'punch' | 'hit';
      expect(m.scale).toBeGreaterThanOrEqual(ACCENT_SCALES[kind].min);
      expect(m.scale).toBeLessThanOrEqual(ACCENT_SCALES[kind].max);
    }
  });

  it('keeps accents off the moment a punch-in jumps in', () => {
    const out = run(plan());
    const jumps = bases(out)
      .filter((m) => m.kind === 'punch-in')
      .map((m) => m.range.startMs);
    for (const a of accents(out)) {
      expect(jumps.every((ms) => Math.abs(ms - a.range.startMs) >= 500)).toBe(true);
    }
  });

  it('adds no accent when the user already placed three', () => {
    const own = [2100, 14_000, 25_900].map((startMs, k) => ({
      id: `own-${String(k)}`,
      kind: 'punch',
      range: { startMs, endMs: startMs + 400 },
    }));
    const out = run(plan({ camera: { moves: own } }));
    expect(accents(out).map((m) => m.id)).toEqual(['own-0', 'own-1', 'own-2']);
  });

  it("never changes the user's moves or sounds, and works around their base moves", () => {
    const own = {
      id: 'cam-twist',
      kind: 'punch-in',
      range: { startMs: 18_000, endMs: 21_000 },
      scale: 1.1,
    };
    const sfx = { id: 'sfx-mine', trackId: 'ding', atMs: 18_000, gainDb: -10 };
    const p = plan({ camera: { moves: [own] }, audio: { sfx: [sfx] } });
    const out = run(p, 'punchy');
    expect(moves(out).find((m) => m.id === 'cam-twist')).toEqual(moves(p)[0]);
    expect(out.audio.sfx?.find((s) => s.id === 'sfx-mine')).toEqual(sfx);
    for (const m of bases(out).filter((m) => isAutoId(m.id))) {
      expect(m.range.endMs <= 18_000 || m.range.startMs >= 21_000, m.id).toBe(true);
    }
    for (const s of (out.audio.sfx ?? []).filter((s) => isAutoId(s.id))) {
      expect(Math.abs(s.atMs - 18_000)).toBeGreaterThanOrEqual(5000);
    }
  });

  it('replaces only its own items when run again', () => {
    const once = run(plan({ audio: { sfx: [{ id: 'sfx-mine', trackId: 'ding', atMs: 500 }] } }));
    expect(run(once)).toEqual(once);
    const calmer = run(once, 'subtle');
    expect(bases(calmer).length).toBeLessThan(bases(once).length);
    expect(calmer.audio.sfx?.some((s) => s.id === 'sfx-mine')).toBe(true);
    expect(moves(calmer).every((m) => m.scale <= 1.08)).toBe(true);
  });

  it('moves harder as intensity goes up', () => {
    const peak = (i: MotionIntensity) => Math.max(...bases(run(plan(), i)).map((m) => m.scale));
    expect(peak('subtle')).toBeLessThan(peak('normal'));
    expect(peak('normal')).toBeLessThan(peak('punchy'));
    expect(bases(run(plan(), 'subtle')).every((m) => m.kind === 'zoom')).toBe(true);
  });

  it('stays out of split visuals', () => {
    const split = {
      id: 'stat',
      template: 'stat-counter',
      anchor: { startWord: 30, endWord: 36 },
      layout: 'split',
      data: { value: 15, label: 'references' },
      theme: 'style-default',
    };
    const out = run(plan({ visuals: [split] }), 'punchy');
    const range = { startMs: 30 * 700, endMs: 36 * 700 + 600 };
    for (const m of moves(out)) {
      expect(m.range.endMs <= range.startMs || m.range.startMs >= range.endMs, m.id).toBe(true);
    }
  });

  it('stays out of full-screen visuals, and keeps accents off a visual entrance', () => {
    const photo = (startWord: number, endWord: number) => ({
      id: `p-${String(startWord)}`,
      template: 'photo',
      anchor: { startWord, endWord },
      layout: 'full-screen',
      data: { image: '/tmp/a.jpg' },
      theme: 'style-default',
    });
    const out = run(plan({ visuals: [photo(30, 36), photo(37, 40)] }), 'punchy');
    const range = { startMs: 30 * 700, endMs: 40 * 700 + 600 };
    for (const m of moves(out).filter((move) => isAutoId(move.id))) {
      const end = isAccentKind(m.kind) ? m.range.endMs + 600 : m.range.endMs;
      expect(end <= range.startMs || m.range.startMs >= range.endMs, m.id).toBe(true);
    }
  });
});

describe('auto motion sound effects', () => {
  const cuts = [
    { id: 'c-long', range: { startMs: 9000, endMs: 10_400 }, reason: 'dead-air' },
    { id: 'c-short', range: { startMs: 30_100, endMs: 30_400 }, reason: 'dead-air' },
  ];

  it('peaks a whoosh on each hard cut, not on a breath-length cut', () => {
    const out = run(plan({ cuts, style: { id: 'mural', slots: {} } }));
    const at = (out.audio.sfx ?? []).map((s) => s.atMs);
    expect(at).toContain(9000 - 350);
    expect(at.some((ms) => ms >= 29_000 && ms <= 30_400)).toBe(false);
    expect(out.audio.sfx?.every((s) => s.trackId === 'whoosh' && s.gainDb <= -12)).toBe(true);
  });

  it('opens the hook card with a whoosh and spaces the rest out', () => {
    const hook = { text: '3 mistakes I made' };
    const out = run(
      plan({ style: { id: 'mural', slots: { hook, featured: [cue('a', 5), cue('b', 8)] } } }),
    );
    const at = (out.audio.sfx ?? []).map((s) => s.atMs);
    expect(at[0]).toBe(0);
    at.slice(1).forEach((ms, k) => {
      expect(ms - (at[k] ?? 0)).toBeGreaterThanOrEqual(9000);
    });
  });

  it('adds whooshes on featured cards only from normal up', () => {
    const p = plan();
    expect(run(p, 'subtle').audio.sfx ?? []).toEqual([]);
    expect((run(p, 'normal').audio.sfx ?? []).length).toBeGreaterThan(0);
  });

  it('adds no sound when there is no whoosh to use', () => {
    const result = autoMotion({
      plan: plan({ cuts }),
      analysis: ANALYSIS,
      intensity: 'punchy',
      sounds: ['pop'],
    });
    expect(result.sfx).toEqual([]);
    expect(result.added.sfx).toBe(0);
  });
});
