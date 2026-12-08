import type { Analysis } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { capabilityIssues } from '../../src/domain/capabilities.js';
import { exampleAnalysis, examplePlan as plan } from '../fixtures.js';

const analysis: Analysis = { ...exampleAnalysis(), faces: 'ready' };
const base = {
  analysis,
  styleIds: ['billboard'],
  trackIds: ['lofi-warm-01'],
  lutIds: ['neutral', 'warm'],
  sfxIds: ['whoosh', 'pop'],
  profileIds: ['ali'],
};

const sfx = (trackId: string) => ({ id: 's1', trackId, atMs: 500, gainDb: -6 });

describe('capabilityIssues', () => {
  it('passes the example plan', () => {
    expect(capabilityIssues({ ...base, plan: plan() })).toEqual([]);
  });

  it('accepts every canvas and every Phase 2 field whose ids exist', () => {
    const withAll = plan({
      canvases: ['9:16', '16:9', '1:1', '4:5', '4:3'],
      camera: { moves: [{ id: 'z1', range: { startMs: 0, endMs: 1000 } }] },
      grade: { lutId: 'warm' },
      audio: { sfx: [sfx('whoosh')] },
      style: { id: 'billboard', slots: {}, profileId: 'ali' },
    });
    expect(capabilityIssues({ ...base, plan: withAll })).toEqual([]);
  });

  it('checks the LUT of every grade range', () => {
    const range = (lutId: string, startWord: number) => ({
      anchor: { startWord, endWord: startWord },
      lutId,
    });
    const issues = capabilityIssues({
      ...base,
      plan: plan({ grade: { lutId: 'warm', ranges: [range('warm', 0), range('wram', 2)] } }),
    });
    expect(issues.map((i) => [i.code, i.path])).toEqual([
      ['LUT_NOT_FOUND', 'grade.ranges[1].lutId'],
    ]);
  });

  it('rejects an unknown LUT, sound effect or style profile with a did-you-mean', () => {
    const issues = capabilityIssues({
      ...base,
      plan: plan({
        grade: { lutId: 'wram' },
        audio: { sfx: [sfx('whosh')] },
        style: { id: 'billboard', slots: {}, profileId: 'alli' },
      }),
    });
    expect(issues.map((i) => [i.code, i.path])).toEqual([
      ['LUT_NOT_FOUND', 'grade.lutId'],
      ['SFX_NOT_FOUND', 'audio.sfx[0].trackId'],
      ['STYLE_PROFILE_NOT_FOUND', 'style.profileId'],
    ]);
    expect(issues.map((i) => i.hint)).toEqual([
      expect.stringContaining('Did you mean "warm"?'),
      expect.stringContaining('Did you mean "whoosh"?'),
      expect.stringContaining('Did you mean "ali"?'),
    ]);
  });

  it('lists what exists when nothing is close', () => {
    const issues = capabilityIssues({ ...base, plan: plan({ grade: { lutId: 'teal-orange' } }) });
    expect(issues[0]?.hint).toBe('Available colour LUTs: "neutral", "warm". Or remove grade.');
  });

  it('warns that a face-aimed camera move uses the centre when the clip has no face track', () => {
    const moves = [{ id: 'z1', range: { startMs: 0, endMs: 1000 }, target: 'face' }];
    const noFaces: Analysis = { ...analysis, faces: 'unavailable' };
    const issues = capabilityIssues({
      ...base,
      analysis: noFaces,
      plan: plan({ camera: { moves } }),
    });
    expect(issues).toMatchObject([{ severity: 'warning', code: 'FACE_TRACK_MISSING' }]);
    const fixed = [{ ...moves[0], target: { x: 0.5, y: 0.4 } }];
    expect(
      capabilityIssues({ ...base, analysis: noFaces, plan: plan({ camera: { moves: fixed } }) }),
    ).toEqual([]);
  });

  it('accepts empty Phase 2 lists', () => {
    const empty = plan({ camera: { moves: [] } });
    expect(capabilityIssues({ ...base, plan: { ...empty, visuals: [] } })).toEqual([]);
  });

  it('suggests the closest style', () => {
    const issues = capabilityIssues({
      ...base,
      plan: plan({ style: { id: 'bilboard', slots: {} } }),
    });
    expect(issues[0]?.code).toBe('STYLE_NOT_FOUND');
    expect(issues[0]?.hint).toContain('Did you mean "billboard"?');
  });

  it('rejects an unknown music track', () => {
    const issues = capabilityIssues({ ...base, trackIds: [], plan: plan() });
    expect(issues).toMatchObject([{ code: 'MUSIC_TRACK_NOT_FOUND', path: 'audio.music.trackId' }]);
  });

  it('suggests the closest catalogue track for a typo', () => {
    const typo = plan({ audio: { music: { id: 'm1', trackId: 'lofi-warm-1' } } });
    const issues = capabilityIssues({ ...base, plan: typo });
    expect(issues[0]?.hint).toContain('Did you mean "lofi-warm-01"?');
  });

  it('only warns, with the size and install call, when a catalogue track is not installed', () => {
    const call = 'install_assets {"ids":["music:lofi-warm-01"]}';
    const issues = capabilityIssues({
      ...base,
      trackInstall: { 'lofi-warm-01': { call, sizeBytes: 2_400_000 } },
      plan: plan(),
    });
    expect(issues).toMatchObject([
      { severity: 'warning', code: 'ASSET_NOT_INSTALLED', path: 'audio.music.trackId' },
    ]);
    expect(issues[0]?.message).toContain('(2.4 MB to download)');
    expect(issues[0]?.hint).toBe(`Tell the user the size, then call ${call}.`);
  });

  it('warns when the person mask is missing', () => {
    const noMask: Analysis = { ...analysis, masks: { person: 'unavailable' } };
    const issues = capabilityIssues({ ...base, analysis: noMask, plan: plan() });
    expect(issues).toMatchObject([{ severity: 'warning', code: 'PERSON_MASK_UNAVAILABLE' }]);
  });
});
