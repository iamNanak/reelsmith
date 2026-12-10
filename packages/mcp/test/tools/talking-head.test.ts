import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startHarness, untilDone, type Harness } from '../harness.js';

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

/** Four accents: one more than a talking head carries. */
const BUSY = {
  camera: {
    moves: [400, 1550, 3000, 4200].map((startMs, k) => ({
      id: `accent-${String(k + 1)}`,
      kind: 'punch',
      range: { startMs, endMs: startMs + 400 },
    })),
  },
};

describe('talking-head limits', () => {
  it('plan_edit warns with a field path and still saves the plan', async () => {
    const result = await h.call('plan_edit', { plan: h.plan(clipPath, analysisId, BUSY) });
    expect(result.isError).toBe(false);
    const warnings = result.structured['warnings'] as { code: string; path: string }[];
    expect(warnings).toContainEqual(
      expect.objectContaining({ code: 'PUNCH_INS_TOO_MANY', path: 'camera.moves' }),
    );
  });

  it('render repeats the check on the output as QA', async () => {
    const planned = await h.call('plan_edit', { plan: h.plan(clipPath, analysisId, BUSY) });
    const started = await h.call('render', { planId: planned.structured['planId'] });
    const done = await untilDone(h, started.structured['jobId']);
    expect(done.text).toContain('Output QA: 4 punch-ins and accents');
  });

  it('analyze explains the cuts from cut-notes.json', async () => {
    const dir = join(h.home, '.work', analysisId);
    await mkdir(dir, { recursive: true });
    const notes = {
      version: 1,
      takes: [
        {
          reason: 'Kept the last of 2 takes (at 3.0 s): fluent.',
          attempts: [
            {
              range: { startMs: 400, endMs: 1200 },
              text: 'So um today',
              flaws: ['1 filler'],
              kept: false,
            },
            { range: { startMs: 3000, endMs: 3800 }, text: 'So today', flaws: [], kept: true },
          ],
        },
      ],
      restarts: [],
      tighten: [],
      edgesMoved: 0,
    };
    await writeFile(join(dir, 'cut-notes.json'), JSON.stringify(notes));
    const result = await h.call('analyze', { clipPath });
    expect(result.text).toContain('best takes (1 sentence said more than once');
    expect(result.text).toContain('drop 0.40s–1.20s "So um today" (1 filler)');
  });
});
