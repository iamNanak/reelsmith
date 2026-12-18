import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TextFinder } from '@reelsmith/analyze';
import { afterEach, describe, expect, it } from 'vitest';
import { createBrollLibrary } from '../../src/adapters/broll/broll-library.adapter.js';
import { startHarness, type Harness } from '../harness.js';

let h: Harness | undefined;

afterEach(async () => {
  await h?.close();
  h = undefined;
});

const QUOTE = 'prices rose by ten percent';

/** Vision's answer for the screenshot: one line holding the quote. */
const text: TextFinder = {
  find: () =>
    Promise.resolve([
      [{ x: 0.1, y: 0.3, width: 0.8, height: 0.04, text: `Last year ${QUOTE}`, confidence: 1 }],
    ]),
};

describe('plan_edit source-card', () => {
  it('saves the plan with imageSize and the boxes it found', async () => {
    h = await startHarness({ overrides: { broll: createBrollLibrary({ text }) } });
    const clipPath = await h.clip('take1.mov', 'original bytes');
    const analyzed = await h.call('analyze', { clipPath });
    const analysisId = String(analyzed.structured['analysisId']);
    await mkdir(join(h.home, 'Pictures'), { recursive: true });
    const image = join(h.home, 'Pictures', 'page.png');
    await writeFile(image, 'png bytes');
    const visual = {
      id: 'card-1',
      template: 'source-card',
      anchor: { startWord: 10, endWord: 14 },
      layout: 'full-screen',
      data: { image, quotes: [{ text: QUOTE }] },
    };
    const result = await h.call('plan_edit', {
      plan: h.plan(clipPath, analysisId, { visuals: [visual] }),
    });
    expect(result.isError).toBe(false);
    const saved = await h.container.services.work.loadPlan(String(result.structured['planId']));
    if (!saved.ok) throw new Error(saved.error.message);
    const data = saved.value.visuals?.[0]?.data as {
      imageSize: unknown;
      quotes: { boxes?: unknown[] }[];
    };
    // The fake probe sizes every picture 1080×1920.
    expect(data.imageSize).toEqual({ width: 1080, height: 1920 });
    expect(data.quotes[0]?.boxes).toHaveLength(1);
  });

  it('is idempotent: the saved plan gives the same planId without reading the text again', async () => {
    let finds = 0;
    const counted: TextFinder = { find: (req) => ((finds += 1), text.find(req)) };
    h = await startHarness({ overrides: { broll: createBrollLibrary({ text: counted }) } });
    const clipPath = await h.clip('take1.mov', 'original bytes');
    const analyzed = await h.call('analyze', { clipPath });
    const analysisId = String(analyzed.structured['analysisId']);
    await mkdir(join(h.home, 'Pictures'), { recursive: true });
    const image = join(h.home, 'Pictures', 'page.png');
    await writeFile(image, 'png bytes');
    const visual = {
      id: 'card-1',
      template: 'source-card',
      anchor: { startWord: 10, endWord: 14 },
      layout: 'full-screen',
      data: { image, quotes: [{ text: QUOTE }] },
    };
    const plan = h.plan(clipPath, analysisId, { visuals: [visual] });
    const first = await h.call('plan_edit', { plan });
    const planId = String(first.structured['planId']);
    const saved = await h.container.services.work.loadPlan(planId);
    if (!saved.ok) throw new Error(saved.error.message);
    const again = await h.call('plan_edit', { plan: saved.value });
    expect(again.isError).toBe(false);
    expect(again.structured['planId']).toBe(planId);
    expect(finds).toBe(1);
    const repeat = await h.call('plan_edit', { plan });
    expect(repeat.structured['planId']).toBe(planId);
  });
});
