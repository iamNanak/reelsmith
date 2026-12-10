import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzedAndPlanned, startHarness, type Harness } from '../harness.js';

let h: Harness | undefined;

afterEach(async () => {
  await h?.close();
  h = undefined;
});

async function start() {
  const harness = await startHarness();
  h = harness;
  const { planId } = await analyzedAndPlanned(harness);
  const picture = async (name: string) => {
    await mkdir(join(harness.home, 'Pictures'), { recursive: true });
    const path = join(harness.home, 'Pictures', name);
    await writeFile(path, 'picture bytes');
    return path;
  };
  return { harness, planId, picture };
}

const anchor = { startWord: 0, endWord: 3 };

async function brollOf(harness: Harness, planId: unknown) {
  const plan = await harness.container.services.work.loadPlan(String(planId));
  if (!plan.ok) throw new Error(plan.error.message);
  return plan.value.broll;
}

describe('revise with B-roll', () => {
  it('expands ~ in add_broll and update_broll.changes.path (Review Focus 1)', async () => {
    const s = await start();
    const first = await s.picture('a b ü.jpg');
    const second = await s.picture('c.png');
    const added = await s.harness.call('revise', {
      planId: s.planId,
      commands: [
        {
          op: 'add_broll',
          broll: { id: 'pic-1', path: '~/Pictures/a b ü.jpg', anchor, layout: 'card' },
        },
      ],
    });
    expect(added.isError).toBe(false);
    expect((await brollOf(s.harness, added.structured['planId']))?.[0]?.path).toBe(first);
    const updated = await s.harness.call('revise', {
      planId: added.structured['planId'],
      commands: [{ op: 'update_broll', id: 'pic-1', changes: { path: '~/Pictures/c.png' } }],
    });
    expect(updated.isError).toBe(false);
    expect((await brollOf(s.harness, updated.structured['planId']))?.[0]?.path).toBe(second);
  });

  it('a bad path is an issue at commands[i].broll.path', async () => {
    const s = await start();
    const result = await s.harness.call('revise', {
      planId: s.planId,
      commands: [
        { op: 'add_broll', broll: { id: 'pic-1', path: 'rel/x.jpg', anchor, layout: 'card' } },
      ],
    });
    expect(result.isError).toBe(true);
    const issues = result.structured['issues'] as { code: string; path: string }[];
    expect(issues.map((i) => [i.code, i.path])).toEqual([
      ['PATH_RELATIVE', 'commands[0].broll.path'],
    ]);
  });

  it('revise add_broll then undo restores the previous planId', async () => {
    const s = await start();
    const path = await s.picture('a.jpg');
    const added = await s.harness.call('revise', {
      planId: s.planId,
      commands: [{ op: 'add_broll', broll: { id: 'pic-1', path, anchor, layout: 'card' } }],
    });
    expect(added.text).toContain('broll');
    const undone = await s.harness.call('undo', { planId: added.structured['planId'] });
    expect(undone.structured['planId']).toBe(s.planId);
  });
});
