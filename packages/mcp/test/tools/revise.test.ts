import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzedAndPlanned, startHarness, type Harness } from '../harness.js';

let h: Harness;
const harnesses: Harness[] = [];

afterEach(async () => {
  for (const harness of harnesses.splice(0)) await harness.close();
});

async function start(home?: string): Promise<Harness> {
  h = await startHarness(home === undefined ? {} : { home });
  harnesses.push(h);
  return h;
}

function issueCodes(warnings: unknown): string[] {
  return (warnings as { code: string }[]).map((issue) => issue.code);
}

const warmer = [{ op: 'set_grade', grade: { lutId: 'warm', strength: 0.5 } }];

describe('revise, undo, redo', () => {
  it('applies commands as one step, checks the new plan and saves it', async () => {
    await start();
    const { planId } = await analyzedAndPlanned(h);
    const result = await h.call('revise', {
      planId,
      description: 'warmer, no pause cut, a whoosh',
      commands: [
        ...warmer,
        { op: 'remove_cut', id: 'cut-pause' },
        { op: 'add_sfx', sfx: { id: 'sfx-1', trackId: 'whoosh', atMs: 600 } },
        { op: 'set_canvases', canvases: ['9:16', '1:1'] },
      ],
    });
    expect(result.isError).toBe(false);
    const next = String(result.structured['planId']);
    expect(next).not.toBe(planId);
    expect(result.structured['changes']).toEqual([
      'cuts: −cut-pause (now 1)',
      'canvases: 9:16 → 9:16, 1:1',
      'sound effects: +sfx-1 (now 1)',
      'grade: none → warm at 50%',
    ]);
    expect(result.text).toContain('warmer, no pause cut, a whoosh');
    const rendered = await h.call('render', { planId: next });
    expect(rendered.isError).toBe(false);
  });

  it('returns every bad command with its path, and keeps the plan', async () => {
    await start();
    const { planId } = await analyzedAndPlanned(h);
    const bad = await h.call('revise', {
      planId,
      commands: [{ op: 'remove_cut' }, { op: 'teleport' }],
    });
    expect(bad.isError).toBe(true);
    const paths = (bad.structured['issues'] as { path: string }[]).map((issue) => issue.path);
    expect(paths).toEqual(expect.arrayContaining(['commands[0].id', 'commands[1].op']));
  });

  it('runs plan_edit checks on the result (unknown LUT) and edit checks (unknown cut)', async () => {
    await start();
    const { planId } = await analyzedAndPlanned(h);
    const lut = await h.call('revise', {
      planId,
      commands: [{ op: 'set_grade', grade: { lutId: 'wram' } }],
    });
    expect(lut.text).toContain('LUT_NOT_FOUND');
    expect(lut.text).toContain('Did you mean "warm"?');
    const cut = await h.call('revise', { planId, commands: [{ op: 'remove_cut', id: 'cut-9' }] });
    expect(cut.isError).toBe(true);
    expect(cut.text).toContain('cut-9');
  });

  it('undoes and redoes, and the history survives a restart', async () => {
    await start();
    const { planId, analysisId } = await analyzedAndPlanned(h);
    const first = await h.call('revise', { planId, commands: warmer });
    const warm = String(first.structured['planId']);
    const second = await h.call('revise', {
      planId: warm,
      commands: [{ op: 'set_captions_enabled', enabled: false }],
    });
    const noCaptions = String(second.structured['planId']);
    const home = h.home;
    const restarted = await start(home);

    const undone = await restarted.call('undo', { planId: noCaptions });
    expect(undone.structured).toMatchObject({ planId: warm, changes: ['captions: turned on'] });
    expect(undone.text).toContain('Undid: Turned captions off');
    const again = await restarted.call('undo', { planId: warm });
    expect(again.structured['planId']).toBe(planId);
    const none = await restarted.call('undo', { planId });
    expect(none.text).toContain('NOTHING_TO_UNDO');
    const redone = await restarted.call('redo', { planId });
    expect(redone.structured['planId']).toBe(warm);
    const saved = JSON.parse(
      await readFile(join(home, '.work', analysisId, 'revisions.json'), 'utf8'),
    ) as { cursor: number; entries: unknown[] };
    expect(saved).toMatchObject({ cursor: 1 });
    expect(saved.entries).toHaveLength(3);
  });

  it("undo and redo return the plan's problems, as plan_edit gives them (B1)", async () => {
    await start();
    const { planId, clipPath, analysisId } = await analyzedAndPlanned(h);
    const planned = await h.call('plan_edit', { plan: h.plan(clipPath, analysisId) });
    expect(planned.structured['planId']).toBe(planId);
    const codes = issueCodes(planned.structured['warnings']);
    expect(codes).toContain('CAPTIONS_UNDER_APP_UI');
    const warm = String(
      (await h.call('revise', { planId, commands: warmer })).structured['planId'],
    );
    const undone = await h.call('undo', { planId: warm });
    expect(undone.structured['planId']).toBe(planId);
    expect(issueCodes(undone.structured['warnings'])).toEqual(codes);
    expect(undone.text).toContain('CAPTIONS_UNDER_APP_UI');
    const redone = await h.call('redo', { planId });
    expect(issueCodes(redone.structured['warnings'])).toContain('CAPTIONS_UNDER_APP_UI');
  });

  it('undo needs the current plan; a new revise drops what was undone', async () => {
    await start();
    const { planId } = await analyzedAndPlanned(h);
    const warm = String(
      (await h.call('revise', { planId, commands: warmer })).structured['planId'],
    );
    const stale = await h.call('undo', { planId });
    expect(stale.text).toContain('PLAN_NOT_CURRENT');
    expect(stale.text).toContain(warm);
    await h.call('undo', { planId: warm });
    const branch = await h.call('revise', {
      planId,
      commands: [{ op: 'set_captions_enabled', enabled: false }],
    });
    const branchId = String(branch.structured['planId']);
    const redo = await h.call('redo', { planId: branchId });
    expect(redo.text).toContain('NOTHING_TO_REDO');
  });

  it('writes, refuses an overlapping segment, and undoes a translation (B23)', async () => {
    await start();
    const { planId } = await analyzedAndPlanned(h);
    const segments = [{ startWord: 0, endWord: 3, text: 'Nadie te dice esto' }];
    const set = await h.call('revise', {
      planId,
      commands: [{ op: 'set_caption_translations', lang: 'es', segments }],
    });
    expect(set.isError).toBe(false);
    expect(set.structured['changes']).toEqual(['captions: translation es, 1 segment']);
    const spanish = String(set.structured['planId']);
    const overlap = await h.call('revise', {
      planId: spanish,
      commands: [{ op: 'set_caption_translation', startWord: 2, endWord: 5, text: 'x' }],
    });
    expect(overlap.isError).toBe(true);
    expect(overlap.text).toContain('CAPTION_TRANSLATION_OVERLAP');
    const undone = await h.call('undo', { planId: spanish });
    expect(undone.structured).toMatchObject({
      planId,
      changes: ['captions: translation removed'],
    });
  });
});
