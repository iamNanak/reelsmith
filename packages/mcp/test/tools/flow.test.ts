import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { TOOL_NAMES } from '../../src/server.js';
import { startHarness, type Harness } from '../harness.js';

let h: Harness;

afterEach(async () => {
  await h.close();
});

describe('analyze → plan_edit → render → job_status → look', () => {
  it('lists the five tools with input schemas', async () => {
    h = await startHarness();
    const { tools } = await h.client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([...TOOL_NAMES].sort());
    for (const tool of tools) {
      expect(tool.description?.length).toBeGreaterThan(40);
      expect(tool.inputSchema.type).toBe('object');
    }
  });

  it('turns a clip into a reel under REELSMITH_HOME', async () => {
    h = await startHarness();
    const clipPath = await h.clip('take1.mov');

    const analyzed = await h.call('analyze', { clipPath });
    expect(analyzed.isError).toBe(false);
    const analysisId = String(analyzed.structured['analysisId']);
    expect(analysisId).toMatch(/^an-[a-f0-9]{12}$/);
    expect(analyzed.text).toContain('[0.4s] 0:Nobody 1:tells');
    expect(analyzed.text).toContain('suggested cuts');
    expect(analyzed.text).toContain('person mask: ready');
    expect(analyzed.images.length).toBeGreaterThan(0);
    expect(analyzed.images[0]?.mimeType).toBe('image/jpeg');

    const planned = await h.call('plan_edit', { plan: h.plan(clipPath, analysisId) });
    expect(planned.isError).toBe(false);
    const planId = String(planned.structured['planId']);
    expect(planId).toMatch(/^pl-[a-f0-9]{16}$/);
    const planFiles = await readdir(join(h.home, '.work', analysisId));
    expect(planFiles).toContain(`plan-${planId.slice(3)}.json`);

    const rendered = await h.call('render', { planId });
    expect(rendered.structured).toMatchObject({ state: 'succeeded', kind: 'render' });
    const outputPath = String(rendered.structured['outputPath']);
    expect(outputPath).toBe(join(h.home, 'take1.mp4'));
    expect(existsSync(outputPath)).toBe(true);
    expect(existsSync(`${outputPath}.part`)).toBe(false);

    const jobId = String(rendered.structured['jobId']);
    const status = await h.call('job_status', { jobId, waitMs: 0 });
    expect(status.structured).toMatchObject({ state: 'succeeded', percent: 100, outputPath });

    const look = await h.call('look', { jobId });
    expect(look.isError).toBe(false);
    expect(look.images).toHaveLength(6);
    expect(look.texts.some((text) => /^\d+\.\ds "\w+"$/.test(text))).toBe(true);
  });

  it('accepts the plan as a JSON string, with the same planId as the object', async () => {
    h = await startHarness();
    const clipPath = await h.clip('take1.mov');
    const analysisId = String((await h.call('analyze', { clipPath })).structured['analysisId']);
    const plan = h.plan(clipPath, analysisId);
    const asObject = await h.call('plan_edit', { plan });
    const reordered = Object.fromEntries(Object.entries(plan).reverse());
    const asString = await h.call('plan_edit', { plan: JSON.stringify(reordered, null, 2) });
    expect(asString.isError).toBe(false);
    expect(asString.structured['planId']).toBe(asObject.structured['planId']);
  });

  it('renders a second take of the same clip name to "take1 (2).mp4"', async () => {
    h = await startHarness();
    const clipPath = await h.clip('take1.mov');
    const analysisId = String((await h.call('analyze', { clipPath })).structured['analysisId']);
    const first = await h.call('plan_edit', { plan: h.plan(clipPath, analysisId) });
    const second = await h.call('plan_edit', {
      plan: h.plan(clipPath, analysisId, { cuts: [] }),
    });
    const a = await h.call('render', { planId: first.structured['planId'] });
    const b = await h.call('render', { planId: second.structured['planId'] });
    expect(a.structured['outputPath']).toBe(join(h.home, 'take1.mp4'));
    expect(b.structured['outputPath']).toBe(join(h.home, 'take1 (2).mp4'));
    expect(a.text).not.toContain('new file:');
    expect(b.text).toContain(
      `new file: ${join(h.home, 'take1 (2).mp4')} (the earlier render ${join(h.home, 'take1.mp4')} still exists, unchanged; check and share the new file)`,
    );
    expect(b.structured['outputs']).toEqual([
      expect.objectContaining({ previousPath: join(h.home, 'take1.mp4') }),
    ]);
  });

  it('does not call a numbered name new when the earlier name is gone', async () => {
    h = await startHarness();
    const clipPath = await h.clip('take1.mov');
    const analysisId = String((await h.call('analyze', { clipPath })).structured['analysisId']);
    const first = await h.call('plan_edit', { plan: h.plan(clipPath, analysisId) });
    const second = await h.call('plan_edit', {
      plan: h.plan(clipPath, analysisId, { canvases: ['9:16', '16:9'] }),
    });
    await h.call('render', { planId: first.structured['planId'] });
    const b = await h.call('render', { planId: second.structured['planId'] });
    expect(b.text).toContain(`new file: ${join(h.home, 'take1 (2).mp4')}`);
    expect(b.text).not.toContain(`new file: ${join(h.home, 'take1 16x9 (2).mp4')}`);
  });
});
