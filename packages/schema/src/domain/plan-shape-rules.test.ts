import { describe, expect, it } from 'vitest';
import { parsedPlan } from '../../test/fixtures.js';
import { checkPlanShape } from './plan-shape-rules.js';

function cut(id: string, startMs: number, endMs: number) {
  return { id, range: { startMs, endMs }, reason: 'manual' as const };
}

describe('checkPlanShape', () => {
  it('finds nothing wrong with the fixture plan', () => {
    expect(checkPlanShape(parsedPlan())).toEqual([]);
  });

  it('allows touching cuts', () => {
    const plan = parsedPlan({ cuts: [cut('a', 100, 200), cut('b', 200, 300)] });

    expect(checkPlanShape(plan)).toEqual([]);
  });

  it('reports overlapping cuts at the later start', () => {
    const plan = parsedPlan({ cuts: [cut('a', 100, 300), cut('b', 200, 400)] });

    expect(checkPlanShape(plan)).toEqual([
      expect.objectContaining({ code: 'CUTS_OVERLAP', path: 'cuts[1].range.startMs' }),
    ]);
  });

  it('reports unsorted cuts', () => {
    const plan = parsedPlan({ cuts: [cut('a', 500, 600), cut('b', 100, 200), cut('c', 700, 800)] });

    expect(checkPlanShape(plan)).toEqual([
      expect.objectContaining({ code: 'CUTS_NOT_SORTED', path: 'cuts[1].range.startMs' }),
    ]);
  });

  it('reports a duplicate canvas', () => {
    const plan = parsedPlan({ canvases: ['9:16', '1:1', '9:16'] });

    expect(checkPlanShape(plan)).toEqual([
      expect.objectContaining({ code: 'DUPLICATE_CANVAS', path: 'canvases[2]' }),
    ]);
  });

  it('reports an id shared by a cut and the music', () => {
    const plan = parsedPlan({
      cuts: [cut('track', 100, 200)],
      audio: { music: { id: 'track', trackId: 'lofi-01' } },
    });

    expect(checkPlanShape(plan)).toEqual([
      expect.objectContaining({ code: 'DUPLICATE_ID', path: 'audio.music.id' }),
    ]);
  });

  it('reports two overrides for the same word', () => {
    const overrides = [
      { word: 3, text: 'Hi' },
      { word: 3, text: 'Hello' },
    ];
    const plan = parsedPlan({ captions: { overrides } });

    expect(checkPlanShape(plan)).toEqual([
      expect.objectContaining({ code: 'DUPLICATE_OVERRIDE', path: 'captions.overrides[1].word' }),
    ]);
  });

  it('reports two dictionary rules for the same words, ignoring case and punctuation', () => {
    const replace = [
      { from: 'Wicked Club', to: 'Wiki Club' },
      { from: 'Wiki', to: 'Wiki' },
      { from: 'wicked  club.', to: 'WikiClub' },
    ];
    const plan = parsedPlan({ captions: { replace } });

    expect(checkPlanShape(plan)).toEqual([
      expect.objectContaining({ code: 'DUPLICATE_REPLACE', path: 'captions.replace[2].from' }),
    ]);
  });

  it('gives every issue a fix hint and error severity', () => {
    const plan = parsedPlan({
      canvases: ['9:16', '9:16'],
      cuts: [cut('a', 1, 9), cut('a', 5, 20)],
    });
    const issues = checkPlanShape(plan);

    expect(issues).toHaveLength(3);
    for (const issue of issues) {
      expect(issue.severity).toBe('error');
      expect(issue.hint).toBeTruthy();
    }
  });
});
