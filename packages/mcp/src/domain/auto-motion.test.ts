import {
  ACCENT_SCALES,
  checkPlanAgainstAnalysis,
  isAccentKind,
  type EditPlan,
  type TranscriptWord,
} from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  accents,
  ANALYSIS,
  bases,
  DURATION,
  longestStill,
  moves,
  plan,
  run,
  WORDS,
} from '../../test/auto-motion-fixture.js';
import { isAutoId } from './auto-motion.js';
import { TALKING_HEAD_LIMITS, talkingHeadIssues } from './talking-head-limits.js';
import { isNumberWord } from './word-kinds.js';
import { MOTION_INTENSITIES, type MotionIntensity } from './auto-motion-profile.js';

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

  it('keeps within the talking-head punch-in limit at every intensity', () => {
    for (const intensity of MOTION_INTENSITIES) {
      const out = run(plan(), intensity);
      const punchIns = bases(out).filter((m) => m.kind === 'punch-in');
      expect(punchIns.length, intensity).toBeLessThanOrEqual(TALKING_HEAD_LIMITS.maxPunchIns);
      const found = talkingHeadIssues({ plan: out, analysis: ANALYSIS }).map((i) => i.code);
      expect(found, intensity).not.toContain('PUNCH_INS_TOO_MANY');
    }
  });

  it("counts the user's own punch-ins toward that limit", () => {
    const own = [0, 1].map((k) => ({
      id: `mine-${String(k)}`,
      kind: 'punch-in',
      range: { startMs: 30_000 + k * 3000, endMs: 32_500 + k * 3000 },
    }));
    const out = run(plan({ camera: { moves: own } }));
    expect(moves(out).filter((m) => m.kind === 'punch-in')).toHaveLength(3);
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
      expect(Math.abs(s.atMs - 18_000)).toBeGreaterThanOrEqual(2000);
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

  it('stays out of face-circle visuals', () => {
    const circle = {
      id: 'stat',
      template: 'stat-counter',
      anchor: { startWord: 30, endWord: 36 },
      layout: 'face-circle',
      data: { value: 15, label: 'references' },
      theme: 'style-default',
    };
    const out = run(plan({ visuals: [circle] }), 'punchy');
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
