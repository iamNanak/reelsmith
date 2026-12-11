import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { expandRevisionPaths } from '../../src/domain/revise-paths.js';
import type { RevisionCommand } from '../../src/domain/revise-commands.js';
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

  it('expands ~ in add_broll extraPaths; a bad one is an issue at its index', async () => {
    const s = await start();
    const first = await s.picture('top.jpg');
    const second = await s.picture('below.jpg');
    const broll = { id: 'pic-1', path: first, anchor, layout: 'split-top' };
    const added = await s.harness.call('revise', {
      planId: s.planId,
      commands: [{ op: 'add_broll', broll: { ...broll, extraPaths: ['~/Pictures/below.jpg'] } }],
    });
    expect(added.isError).toBe(false);
    expect((await brollOf(s.harness, added.structured['planId']))?.[0]?.extraPaths).toEqual([
      second,
    ]);
    const bad = await s.harness.call('revise', {
      planId: s.planId,
      commands: [{ op: 'add_broll', broll: { ...broll, extraPaths: ['rel/x.jpg'] } }],
    });
    const issues = bad.structured['issues'] as { code: string; path: string }[];
    expect(issues.map((i) => [i.code, i.path])).toEqual([
      ['PATH_RELATIVE', 'commands[0].broll.extraPaths[0]'],
    ]);
  });

  it('keeps trimStartMs through add_broll and update_broll', async () => {
    const s = await start();
    const path = await s.picture('clip.mp4');
    const added = await s.harness.call('revise', {
      planId: s.planId,
      commands: [
        { op: 'add_broll', broll: { id: 'v-1', path, anchor, layout: 'full', trimStartMs: 1500 } },
      ],
    });
    expect(added.isError).toBe(false);
    expect((await brollOf(s.harness, added.structured['planId']))?.[0]?.trimStartMs).toBe(1500);
    const updated = await s.harness.call('revise', {
      planId: added.structured['planId'],
      commands: [{ op: 'update_broll', id: 'v-1', changes: { trimStartMs: 2500 } }],
    });
    expect(updated.isError).toBe(false);
    expect((await brollOf(s.harness, updated.structured['planId']))?.[0]?.trimStartMs).toBe(2500);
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

  it('reads a file:// URL in add_broll as the same absolute path', async () => {
    const s = await start();
    const path = await s.picture('my photo ü.jpg');
    const added = await s.harness.call('revise', {
      planId: s.planId,
      commands: [
        {
          op: 'add_broll',
          broll: { id: 'pic-1', path: pathToFileURL(path).href, anchor, layout: 'card' },
        },
      ],
    });
    expect(added.isError).toBe(false);
    expect((await brollOf(s.harness, added.structured['planId']))?.[0]?.path).toBe(path);
  });

  it('a bad update_broll path is an issue at commands[i].changes.path', async () => {
    const s = await start();
    const result = await s.harness.call('revise', {
      planId: s.planId,
      commands: [
        { op: 'set_captions_enabled', enabled: true },
        { op: 'update_broll', id: 'pic-1', changes: { path: 'pics/x.jpg' } },
      ],
    });
    expect(result.isError).toBe(true);
    const issues = result.structured['issues'] as { code: string; path: string }[];
    expect(issues.map((i) => [i.code, i.path])).toEqual([
      ['PATH_RELATIVE', 'commands[1].changes.path'],
    ]);
  });

  it('lists the B-roll ops in the revise description, with how to clear a field', async () => {
    const s = await start();
    const { tools } = await s.harness.client.listTools();
    const description = tools.find((tool) => tool.name === 'revise')?.description ?? '';
    for (const op of ['add_broll', 'remove_broll', 'update_broll']) {
      expect(description).toContain(op);
    }
    expect(description).toMatch(/cannot clear|can't clear/);
  });
});

describe('expandRevisionPaths with Windows paths', () => {
  const HOME = 'C:\\Users\\me';
  const add = (path: string): RevisionCommand => ({
    op: 'add_broll',
    broll: { id: 'p', path, anchor, layout: 'card' },
  });
  const pathOf = (raw: string) => {
    const result = expandRevisionPaths([add(raw)], HOME);
    const [first] = result.ok ? result.value : [];
    return first?.op === 'add_broll' ? first.broll.path : undefined;
  };

  it('keeps C:\\ paths, strips quotes, reads file:///C:/ URLs and ~\\', () => {
    expect(pathOf('C:\\Users\\me\\Pictures\\a b.jpg')).toBe('C:\\Users\\me\\Pictures\\a b.jpg');
    expect(pathOf('"C:\\Users\\me\\My Pic.jpg"')).toBe('C:\\Users\\me\\My Pic.jpg');
    expect(pathOf('file:///C:/Users/me/My%20Pic.jpg')).toBe('C:\\Users\\me\\My Pic.jpg');
    expect(pathOf('~\\Pictures\\x.jpg')).toBe('C:\\Users\\me\\Pictures\\x.jpg');
  });
});
