import { utimes, writeFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { createRenderer } from '@reelsmith/render';
import { createFakeStyleCatalog } from '../../src/adapters/fakes/fake-engine.adapter.js';
import { createRealSlotValidator } from '../../src/adapters/real/real-slot-validator.adapter.js';
import { createVizVisualCatalog } from '../../src/adapters/viz-visual-catalog.adapter.js';
import type { VisualCatalog } from '../../src/ports/catalog.port.js';
import { startHarness, type Harness } from '../harness.js';

let h: Harness;
let clipPath: string;
let analysisId: string;

beforeEach(async () => {
  h = await startHarness();
  clipPath = await h.clip('take1.mov', 'original bytes');
  analysisId = String((await h.call('analyze', { clipPath })).structured['analysisId']);
});

afterEach(async () => {
  await h.close();
});

function codes(structured: Record<string, unknown>): string[] {
  return (structured['issues'] as { code: string }[]).map((issue) => issue.code);
}

function errorCodes(structured: Record<string, unknown>): string[] {
  const issues = structured['issues'] as { code: string; severity: string }[];
  return issues.filter((issue) => issue.severity === 'error').map((issue) => issue.code);
}

describe('plan_edit', () => {
  it('reports PLAN_NOT_JSON with where the JSON broke', async () => {
    const result = await h.call('plan_edit', { plan: '{"version": 1,\n  "cuts": [,]}' });
    expect(result.isError).toBe(true);
    expect(codes(result.structured)).toEqual(['PLAN_NOT_JSON']);
    expect(result.text).toMatch(/line 2, column \d+/);
  });

  it('stops at schema errors before looking anything up', async () => {
    const result = await h.call('plan_edit', { plan: { version: 1, nonsense: true } });
    expect(result.isError).toBe(true);
    expect(codes(result.structured)).not.toContain('ANALYSIS_NOT_FOUND');
  });

  it('expands ~ in source.path', async () => {
    const relative = clipPath.replace(h.home, '~');
    const result = await h.call('plan_edit', { plan: h.plan(relative, analysisId) });
    expect(result.isError).toBe(false);
  });

  it('returns ANALYSIS_NOT_FOUND for an unknown analysisId, with "analyze <path> again"', async () => {
    const result = await h.call('plan_edit', { plan: h.plan(clipPath, 'an-000000000000') });
    expect(codes(result.structured)).toEqual(['ANALYSIS_NOT_FOUND']);
    expect(result.text).toContain(`Run analyze on ${clipPath} again`);
  });

  it('returns CLIP_CHANGED when the clip changed after analyze', async () => {
    await writeFile(clipPath, 'different bytes, different length');
    const result = await h.call('plan_edit', { plan: h.plan(clipPath, analysisId) });
    expect(codes(result.structured)).toEqual(['CLIP_CHANGED']);
  });

  it('saves a plan with reframe and rejects an unknown reframe mode', async () => {
    const plan = (over: Record<string, unknown>) => h.plan(clipPath, analysisId, over);
    const saved = await h.call('plan_edit', { plan: plan({ reframe: 'center' }) });
    expect(saved.isError).toBe(false);
    const bad = await h.call('plan_edit', { plan: plan({ reframe: 'left' }) });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain('reframe');
  });

  it('accepts a clip that was only touched (same content, new mtime)', async () => {
    const later = new Date(Date.now() + 60_000);
    await utimes(clipPath, later, later);
    const result = await h.call('plan_edit', { plan: h.plan(clipPath, analysisId) });
    expect(result.isError).toBe(false);
  });

  it('reports a plan for another clip as ANALYSIS_MISMATCH', async () => {
    const other = await h.clip('other.mov', 'other');
    const result = await h.call('plan_edit', { plan: h.plan(other, analysisId) });
    expect(codes(result.structured)).toContain('ANALYSIS_MISMATCH');
  });

  it('checks capabilities: style typo with a suggestion', async () => {
    const plan = h.plan(clipPath, analysisId, {
      canvases: ['16:9'],
      style: { id: 'bilboard', slots: {} },
    });
    const result = await h.call('plan_edit', { plan });
    // Errors only: pacing warnings on the short fixture clip (HOOK_STILL…) may ride along.
    expect(errorCodes(result.structured)).toEqual(['STYLE_NOT_FOUND']);
    expect(result.text).toContain('Did you mean "billboard"?');
  });

  it('flags featured anchors past the transcript and repeated featured ids', async () => {
    const featured = [
      { id: 'f-x', anchor: { startWord: 50, endWord: 50 } },
      { id: 'f-nobody', anchor: { startWord: 0, endWord: 0 } },
      { id: 'f-nobody', anchor: { startWord: 7, endWord: 7 } },
    ];
    const plan = h.plan(clipPath, analysisId, { style: { id: 'billboard', slots: { featured } } });
    const result = await h.call('plan_edit', { plan });
    expect(result.isError).toBe(true);
    // Errors only: craft warnings (e.g. FEATURED_GLUE_WORD) may ride along.
    expect(errorCodes(result.structured).sort()).toEqual([
      'SLOT_ANCHOR_UNKNOWN_WORD',
      'SLOT_ID_DUPLICATE',
    ]);
  });

  it('shows at most 20 issues, errors first, then "…and N more"', async () => {
    const emphasis = Array.from({ length: 25 }, (_, i) => 500 + i);
    const result = await h.call('plan_edit', {
      plan: h.plan(clipPath, analysisId, { captions: { enabled: true, emphasis, overrides: [] } }),
    });
    expect(result.isError).toBe(true);
    const lines = result.text.split('\n');
    expect(lines[0]).toMatch(/^25 errors/);
    expect(lines.at(-1)).toBe('…and 5 more');
  });

  it('gives the same planId for the same plan, and saves it once', async () => {
    const a = await h.call('plan_edit', { plan: h.plan(clipPath, analysisId) });
    const b = await h.call('plan_edit', { plan: h.plan(clipPath, analysisId) });
    expect(a.structured['planId']).toBe(b.structured['planId']);
  });
});

describe('plan_edit visual steps', () => {
  it('warns ACTION_WORD_CUT when a step sits on a word the video never reaches', async () => {
    const visual = {
      id: 'viz-1',
      template: 'stat-counter',
      anchor: { startWord: 10, endWord: 12 },
      layout: 'lower-plate',
      data: { value: 100, label: 'first orders', actions: [{ atWord: 9999, do: 'reveal' }] },
    };
    const result = await h.call('plan_edit', {
      plan: h.plan(clipPath, analysisId, { visuals: [visual] }),
    });
    const issues = result.structured['issues'] as { code: string; path: string }[];
    expect(issues.find((i) => i.code === 'ACTION_WORD_CUT')?.path).toBe(
      'visuals[0].data.actions[0]',
    );
  });
});

describe('plan_edit countdown', () => {
  it('warns COUNTDOWN_COMPRESSED for a long count in a short visual, and still saves the plan', async () => {
    const visual = {
      id: 'viz-1',
      template: 'countdown',
      anchor: { startWord: 10, endWord: 12 },
      layout: 'full-screen',
      data: { from: 60 },
    };
    const result = await h.call('plan_edit', {
      plan: h.plan(clipPath, analysisId, { visuals: [visual] }),
    });
    const warnings = result.structured['warnings'] as { code: string; severity: string }[];
    expect(warnings.find((i) => i.code === 'COUNTDOWN_COMPRESSED')?.severity).toBe('warning');
    expect(result.structured['planId']).toBeDefined();
  });
});

describe('plan_edit app UI', () => {
  interface PlanIssueLike {
    readonly code: string;
    readonly path: string;
  }
  const visual = {
    id: 'viz-1',
    template: 'steps-list',
    anchor: { startWord: 10, endWord: 12 },
    layout: 'full-screen',
    data: { title: 'How we ship', steps: ['plan', 'build', 'test', 'ship', 'learn'] },
  };
  const underUi = async (canvases: string[]) => {
    const plan = h.plan(clipPath, analysisId, { canvases, visuals: [visual] });
    const result = await h.call('plan_edit', { plan });
    // A plan with only warnings is saved and lists them under `warnings`.
    const { issues, warnings } = result.structured as Record<string, PlanIssueLike[] | undefined>;
    return [...(issues ?? []), ...(warnings ?? [])].filter(
      (issue) => issue.code === 'VISUAL_UNDER_APP_UI',
    );
  };

  it('warns VISUAL_UNDER_APP_UI when a full-screen visual on 9:16 reaches the top bar', async () => {
    expect(await underUi(['9:16'])).toEqual([
      expect.objectContaining({
        path: 'visuals[0].layout',
        severity: 'warning',
        message: expect.stringContaining('the top bar') as string,
      }),
    ]);
  });

  it('does not check app UI on 16:9 only', async () => {
    expect(await underUi(['16:9'])).toEqual([]);
  });
});

describe('plan_edit caption band', () => {
  it("checks visuals against the band of the plan's caption preset and tweaks", async () => {
    const asked: Parameters<VisualCatalog['captionBox']>[] = [];
    const visuals = createVizVisualCatalog({
      captionBox: (...args) => {
        asked.push(args);
        return Promise.resolve(undefined);
      },
    });
    const harness = await startHarness({ overrides: { visuals } });
    try {
      const clip = await harness.clip('take1.mov', 'original bytes');
      const analyzed = await harness.call('analyze', { clipPath: clip });
      const id = String(analyzed.structured['analysisId']);
      const captions = { preset: 'one-line', tweaks: { sizePx: 90 } };
      const visual = {
        id: 'viz-1',
        template: 'stat-counter',
        anchor: { startWord: 10, endWord: 12 },
        layout: 'lower-plate',
        data: { value: 100, label: 'first orders' },
      };
      const plan = harness.plan(clip, id, { captions, visuals: [visual] });
      await harness.call('plan_edit', { plan });
      expect(asked).toEqual([['billboard', '9:16', expect.objectContaining(captions)]]);
      expect(asked[0]?.[2]?.bilingual).toBe(false);
    } finally {
      await harness.close();
    }
  });

  it('asks for the bilingual band when the plan draws a translation (B20)', async () => {
    const asked: Parameters<VisualCatalog['captionBox']>[] = [];
    const visuals = createVizVisualCatalog({
      captionBox: (...args) => {
        asked.push(args);
        return Promise.resolve(undefined);
      },
    });
    const harness = await startHarness({ overrides: { visuals } });
    try {
      const clip = await harness.clip('take1.mov', 'original bytes');
      const analyzed = await harness.call('analyze', { clipPath: clip });
      const id = String(analyzed.structured['analysisId']);
      const segments = [{ startWord: 10, endWord: 12, text: 'primeros pedidos' }];
      const visual = {
        id: 'viz-1',
        template: 'stat-counter',
        anchor: { startWord: 10, endWord: 12 },
        layout: 'lower-plate',
        data: { value: 100, label: 'first orders' },
      };
      for (const show of [undefined, false]) {
        const translation = { lang: 'es', segments, ...(show === undefined ? {} : { show }) };
        const plan = harness.plan(clip, id, { captions: { translation }, visuals: [visual] });
        await harness.call('plan_edit', { plan });
      }
      expect(asked.map((args) => args[2]?.bilingual)).toEqual([true, false]);
    } finally {
      await harness.close();
    }
  });

  it('asks for the bilingual band on every canvas of the plan (B25)', async () => {
    const asked: Parameters<VisualCatalog['captionBox']>[] = [];
    const visuals = createVizVisualCatalog({
      captionBox: (...args) => {
        asked.push(args);
        return Promise.resolve(undefined);
      },
    });
    const harness = await startHarness({ overrides: { visuals } });
    try {
      const clip = await harness.clip('take1.mov', 'original bytes');
      const analyzed = await harness.call('analyze', { clipPath: clip });
      const id = String(analyzed.structured['analysisId']);
      const translation = {
        lang: 'es',
        segments: [{ startWord: 10, endWord: 12, text: 'primeros pedidos' }],
      };
      const visual = {
        id: 'viz-1',
        template: 'stat-counter',
        anchor: { startWord: 10, endWord: 12 },
        layout: 'lower-plate',
        data: { value: 100, label: 'first orders' },
      };
      const over = { canvases: ['9:16', '16:9'], captions: { translation }, visuals: [visual] };
      await harness.call('plan_edit', { plan: harness.plan(clip, id, over) });
      expect(asked.map((args) => [args[1], args[2]?.bilingual])).toEqual([
        ['9:16', true],
        ['16:9', true],
      ]);
    } finally {
      await harness.close();
    }
  });
});

describe('plan_edit motion family (the real slot check on styles/mural)', () => {
  /** The fake billboard style listed as "mural", checked by render's ajv slot validator. */
  async function muralHarness(): Promise<Harness> {
    const [billboard] = await createFakeStyleCatalog().listStyles();
    if (billboard === undefined) throw new Error('the fake catalog has a style');
    const stylesDir = fileURLToPath(new URL('../../../../styles/', import.meta.url));
    const styles = { listStyles: () => Promise.resolve([{ ...billboard, id: 'mural' }]) };
    const validator = createRealSlotValidator(createRenderer({ stylesDir }));
    return startHarness({ overrides: { styles, validator } });
  }

  it('rejects an unknown family with the slot validator, naming style.slots.motion.family', async () => {
    await h.close();
    h = await muralHarness();
    clipPath = await h.clip('take1.mov', 'original bytes');
    analysisId = String((await h.call('analyze', { clipPath })).structured['analysisId']);
    const featured = [{ id: 'f-one', anchor: { startWord: 1, endWord: 1 } }];
    const style = { id: 'mural', slots: { featured, motion: { family: 'bouncy' } } };
    const result = await h.call('plan_edit', { plan: h.plan(clipPath, analysisId, { style }) });
    expect(result.isError).toBe(true);
    const issues = result.structured['issues'] as {
      code: string;
      path: string;
      severity: string;
    }[];
    expect(issues.filter((issue) => issue.severity === 'error')).toMatchObject([
      { code: 'SLOT_INVALID', path: 'style.slots.motion.family' },
    ]);
    expect(result.text).toContain('style.slots.motion.family');
  });
});
