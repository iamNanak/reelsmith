import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { frameContext, SETTLED } from '../../src/application/frame-context.js';
import { listTemplates } from '../../src/application/templates.js';
import { visualOf } from '../support/frames.js';
import type { VizLayout } from '../../src/domain/safe-area.js';
import { DEFAULT_VIZ_FONTS } from '../../src/domain/theme.js';

const NAMES = 'fade, rise, pop, bounce, slide-up, slide-left, draw-on, count-up, type';

function settledCtx(layout: VizLayout) {
  const visual = visualOf('x', {}, layout);
  const request = {
    visual,
    theme: { id: 'style-default', fonts: DEFAULT_VIZ_FONTS },
    size: canvasSize('9:16'),
    atMs: 0,
    window: { startMs: 0, endMs: 0 },
  };
  return frameContext({ request, motion: SETTLED, report: () => undefined });
}

describe.each(listTemplates().map((t) => [t.id, t] as const))('template %s entrance', (_id, t) => {
  it('accepts a named entrance and never shows it to the template', () => {
    expect(t.validate({ ...t.example, entrance: 'pop' })).toEqual([]);
    const ctx = settledCtx(t.layouts[0] ?? 'full-screen');
    expect(t.frame({ ...t.example, entrance: 'pop' }, ctx)).toEqual(t.frame(t.example, ctx));
  });

  it('rejects an unknown entrance with the nine names', () => {
    const issues = t.validate({ ...t.example, entrance: 'zoom' });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: 'SLOT_INVALID', path: 'data.entrance' });
    expect(issues[0]?.message).toContain(NAMES);
  });
});

describe('entrance on bad data', () => {
  it('leaves non-objects to the slot schema', () => {
    const t = listTemplates()[0];
    expect(t?.validate(null).length).toBeGreaterThan(0);
    expect(t?.validate('pop').length).toBeGreaterThan(0);
  });
});
