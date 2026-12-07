import type { Analysis } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { capabilityIssues } from '../../src/domain/capabilities.js';
import { exampleAnalysis, examplePlan as plan } from '../fixtures.js';

const analysis = exampleAnalysis();
const base = { analysis, styleIds: ['billboard'], trackIds: ['lofi-warm-01'] };

describe('capabilityIssues', () => {
  it('passes the example plan', () => {
    expect(capabilityIssues({ ...base, plan: plan() })).toEqual([]);
  });

  it('rejects canvases other than 9:16 for now', () => {
    const issues = capabilityIssues({ ...base, plan: plan({ canvases: ['9:16', '16:9'] }) });
    expect(issues).toMatchObject([{ code: 'CANVAS_NOT_YET', path: 'canvases[1]' }]);
  });

  it('rejects Phase 2 plan fields this engine would silently ignore', () => {
    const base0 = plan({
      camera: { moves: [{ id: 'z1', range: { startMs: 0, endMs: 1000 } }] },
      grade: { lutId: 'warm-01' },
    });
    const withAll: typeof base0 = {
      ...base0,
      visuals: [{ id: 'v1' } as never],
      audio: { ...base0.audio, sfx: [{ id: 's1', trackId: 'whoosh', atMs: 500, gainDb: -6 }] },
    };
    const issues = capabilityIssues({ ...base, plan: withAll });
    expect(issues.map((i) => [i.code, i.path])).toEqual([
      ['FEATURE_NOT_YET', 'visuals'],
      ['FEATURE_NOT_YET', 'camera'],
      ['FEATURE_NOT_YET', 'grade'],
      ['FEATURE_NOT_YET', 'audio.sfx'],
    ]);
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

  it('warns when the person mask is missing', () => {
    const noMask: Analysis = { ...analysis, masks: { person: 'unavailable' } };
    const issues = capabilityIssues({ ...base, analysis: noMask, plan: plan() });
    expect(issues).toMatchObject([{ severity: 'warning', code: 'PERSON_MASK_UNAVAILABLE' }]);
  });
});
