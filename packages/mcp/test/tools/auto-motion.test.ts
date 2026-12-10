import { afterEach, describe, expect, it } from 'vitest';
import { analyzedAndPlanned, startHarness, type Harness } from '../harness.js';

let h: Harness;

afterEach(async () => {
  await h.close();
});

describe('revise auto_motion', () => {
  it('adds camera moves as one undoable step, and a re-run changes nothing', async () => {
    h = await startHarness();
    const { planId } = await analyzedAndPlanned(h);
    const moved = await h.call('revise', { planId, commands: [{ op: 'auto_motion' }] });
    expect(moved.isError).toBe(false);
    expect(moved.text).toMatch(/did: Auto motion \(normal\): \d+ camera moves?/u);
    expect(String(moved.structured['changes'])).toContain('auto-cam-1');
    expect(moved.text).toContain('next: call render with this planId.');
    const next = String(moved.structured['planId']);
    const again = await h.call('revise', { planId: next, commands: [{ op: 'auto_motion' }] });
    expect(again.isError).toBe(true);
    expect(again.text).toContain('NO_CHANGE');
    const undone = await h.call('undo', { planId: next });
    expect(undone.structured['planId']).toBe(planId);
  });

  it('takes an intensity and refuses an unknown one with its path', async () => {
    h = await startHarness();
    const { planId } = await analyzedAndPlanned(h);
    const bad = await h.call('revise', {
      planId,
      commands: [{ op: 'auto_motion', intensity: 'wild' }],
    });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain('commands[0].intensity');
    const subtle = await h.call('revise', {
      planId,
      commands: [{ op: 'auto_motion', intensity: 'subtle' }],
    });
    expect(subtle.isError, subtle.text).toBe(false);
    expect(subtle.text).toContain('Auto motion (subtle)');
  });

  it('moves its camera moves out of a split visual added later', async () => {
    h = await startHarness();
    const { planId } = await analyzedAndPlanned(h);
    const moved = await h.call('revise', { planId, commands: [{ op: 'auto_motion' }] });
    const split = {
      id: 'stat',
      template: 'stat-counter',
      anchor: { startWord: 2, endWord: 6 },
      layout: 'split',
      data: { value: 15, label: 'references' },
      theme: 'style-default',
    };
    const added = await h.call('revise', {
      planId: String(moved.structured['planId']),
      commands: [{ op: 'add_visual', visual: split }],
    });
    expect(added.isError, added.text).toBe(false);
    expect(String(added.structured['changes'])).toContain('camera moves');
    expect(added.text).not.toMatch(/CAMERA_IN_SPLIT.*auto-cam/u);
  });
});
