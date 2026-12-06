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
