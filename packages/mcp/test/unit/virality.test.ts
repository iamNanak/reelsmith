import { describe, expect, it } from 'vitest';
import { DEFAULT_WEIGHTS, letterGrade, scoreClip } from '../../src/domain/virality.js';
import { repeatCount } from '../../src/domain/virality-parts.js';
import { timedWords } from '../clip-words.js';

function facts(text: string, over: { startMs?: number; endsComplete?: boolean } = {}) {
  const words = timedWords(text, { startMs: 100 });
  return {
    words,
    startMs: over.startMs ?? 0,
    endMs: (words.at(-1)?.range.endMs ?? 0) + 200,
    endsComplete: over.endsComplete ?? true,
  };
}

describe('letterGrade', () => {
  it('maps points to letters and unknown to a dash', () => {
    expect([95, 87, 81, 75, 72, 66, 61, 56, 50, 10].map(letterGrade)).toEqual([
      'A',
      'A-',
      'B+',
      'B',
      'B-',
      'C+',
      'C',
      'C-',
      'D',
      'F',
    ]);
    expect(letterGrade(undefined)).toBe('—');
  });
});

describe('hook', () => {
  it('rewards a question with a number, said fast', () => {
    const { grades } = scoreClip(facts('Why do 9 of 10 stores fail? Here is why.'));
    expect(grades.hook.points).toBeGreaterThanOrEqual(85);
    expect(grades.hook.reason).toContain('question, number');
  });

  it('marks dead air before the first word and a mid-thought opening', () => {
    const late = scoreClip(facts('and then we went home.'), { ...DEFAULT_WEIGHTS });
    const slow = scoreClip({ ...facts('and then we went home.'), startMs: -1200 });
    expect(slow.grades.hook.points).toBeLessThan(late.grades.hook.points ?? 0);
    expect(slow.grades.hook.reason).toContain('first word only at 1.3 s');
    expect(late.grades.hook.reason).toContain('opens mid-thought ("and")');
  });

  it('counts fillers and silent gaps in the first 3 s', () => {
    const { grades } = scoreClip(facts('Um | so this is it.'));
    expect(grades.hook.reason).toContain('1 filler');
    expect(grades.hook.reason).toContain('silent gap');
  });
});

describe('flow', () => {
  it('is clean for fluent speech ending on a full stop', () => {
    const { grades } = scoreClip(facts('We test prices every week. Buyers tell us what works.'));
    expect(grades.flow.points).toBe(100);
    expect(grades.flow.reason).toBe(
      '0 fillers in 10 words, 0 long pauses, no retakes, ends on a full sentence',
    );
  });

  it('loses points for fillers, pauses, repeats and a cut-off ending', () => {
    const rough = facts('Um we we went | uh we went there and', { endsComplete: false });
    const { grades } = scoreClip(rough);
    expect(grades.flow.points).toBeLessThan(40);
    expect(grades.flow.reason).toContain('ends without a full stop');
  });

  it('finds back-to-back repeats', () => {
    expect(repeatCount(timedWords('I I think we went we went home'))).toBe(2);
  });
});

describe('value', () => {
  it('counts numbers, names and how-to words', () => {
    const rich = scoreClip(
      facts('Here is how Shopify grew 40% in 3 years: step one, fix pricing.'),
    );
    const thin = scoreClip(facts('It was a nice day and we liked it a lot really.'));
    expect(rich.grades.value.points).toBeGreaterThan(thin.grades.value.points ?? 100);
    expect(rich.grades.value.reason).toMatch(/^2 numbers, 1 names, 3 how-to words/u);
  });

  it('adds the prompt topic when there is one', () => {
    const base = facts('Pricing is hard. We test it weekly.');
    const on = scoreClip({ ...base, topic: { coverage: 1, matched: ['pric'], hits: [0] } });
    const off = scoreClip({ ...base, topic: { coverage: 0, matched: [], hits: [] } });
    expect(on.grades.value.points).toBeGreaterThan(off.grades.value.points ?? 100);
    expect(on.grades.value.reason).toContain('topic words heard: pric');
  });
});

describe('flow density', () => {
  it('sinks a near-silent span, like a whisper loop leftover of 17 words over 47 s', () => {
    const words = timedWords(
      'So, what do do for Wikipedia? | | | | | | | | | | | | | | | | | | | | | | | | | | | | | | | | | | I am going to show you how to make a video.',
    );
    const loop = { words, startMs: 0, endMs: 47_000, endsComplete: true };
    const { grades } = scoreClip(loop);
    expect(grades.flow.points ?? 100).toBeLessThan(50);
    expect(grades.flow.reason).toContain('only 0.4 words/s over the clip (mostly silence)');
  });

  it('leaves normal speech alone', () => {
    const { grades } = scoreClip(facts('We test prices every week. Buyers tell us what works.'));
    expect(grades.flow.reason).not.toContain('words/s');
  });
});

describe('scoreClip', () => {
  it('never scores trend, and leaves unknown energy and visual out of the total', () => {
    const result = scoreClip(facts('Why do 9 of 10 stores fail?'));
    expect(result.grades.trend).toEqual({
      points: undefined,
      grade: '—',
      reason: 'not scored: no local trend signal',
    });
    expect(result.grades.energy.grade).toBe('—');
    expect(result.grades.visual.grade).toBe('—');
    const { hook, flow, value } = result.grades;
    const mean =
      ((hook.points ?? 0) * 0.3 + (flow.points ?? 0) * 0.2 + (value.points ?? 0) * 0.2) / 0.7;
    expect(result.score).toBe(Math.round(mean));
    expect(result.note).toBeUndefined();
  });

  it('follows the weights', () => {
    const f = facts('Why do 9 of 10 stores fail?');
    const weights = { hook: 1, flow: 0, value: 0, energy: 0, visual: 0, trend: 5 };
    const hookOnly = scoreClip(f, weights);
    expect(hookOnly.score).toBe(hookOnly.grades.hook.points);
  });

  it('scores energy and visual when the source has loudness and shots', () => {
    const f = facts('We test prices every week. Buyers tell us what works.');
    const loudness = { stepMs: 50, db: Array.from({ length: 200 }, () => -20) };
    const result = scoreClip({ ...f, loudness, shots: [{ startMs: 0, endMs: 10_000 }] });
    expect(result.grades.energy.points).toBeDefined();
    expect(result.grades.visual.reason).toBe('one shot, no cuts; faces unknown (no face track)');
  });

  it('lets a weak part pull the score down, and says which', () => {
    const f = facts('It was a nice day and we liked it a lot really.');
    const result = scoreClip(f);
    const { hook, flow, value } = result.grades;
    const mean =
      ((hook.points ?? 0) * 0.3 + (flow.points ?? 0) * 0.2 + (value.points ?? 0) * 0.2) / 0.7;
    expect(value.points ?? 100).toBeLessThan(55);
    const pull = Math.round((55 - (value.points ?? 0)) * 0.5);
    expect(result.score).toBe(Math.round(mean - pull));
    expect(result.note).toBe(`weak Value (${value.grade}) pulls the score down ${String(pull)}`);
  });
});
