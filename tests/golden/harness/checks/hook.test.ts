import { describe, expect, it } from 'vitest';
import { checkHook, type HookCheckInput } from './hook.js';

const caption = (startMs: number, endMs: number) => ({ word: 0, text: 'w', startMs, endMs });
const hookCue = { slot: 'hook', id: 'hook', startMs: 0, endMs: 2500 };

function input(over: {
  hook?: unknown;
  cues?: HookCheckInput['report']['cueEvents'];
  captions?: HookCheckInput['report']['captionEvents'];
}): HookCheckInput {
  const slots = over.hook === undefined ? {} : { hook: over.hook };
  return {
    plan: { style: { id: 'mural', slots } },
    report: {
      cueEvents: over.cues ?? [hookCue],
      captionEvents: over.captions ?? [caption(2500, 3000), caption(3000, 3500)],
      durationMs: 10_000,
    },
    frameMs: 1000 / 30,
  };
}

describe('checkHook', () => {
  it('adds no check when the plan has no hook', () => {
    expect(checkHook(input({}))).toEqual([]);
  });

  it('passes a hook from 0 ms with captions hidden under it and back after', () => {
    expect(checkHook(input({ hook: { text: 'Hi' } }))).toMatchObject([
      { name: 'hook', status: 'pass', detail: expect.stringContaining('0–2500 ms') as string },
    ]);
  });

  it('fails when a caption shows under a hiding hook', () => {
    const [check] = checkHook(input({ hook: { text: 'Hi' }, captions: [caption(1000, 3000)] }));

    expect(check).toMatchObject({ status: 'fail' });
    expect(check?.detail).toContain('caption "w" shows at 1000 ms under the hook');
  });

  it('allows one frame of overlap from frame snapping', () => {
    const captions = [caption(2480, 3000)];

    expect(checkHook(input({ hook: { text: 'Hi' }, captions }))[0]?.status).toBe('pass');
  });

  it('keeps captions on when the plan says show', () => {
    const captions = [caption(0, 3000)];

    expect(checkHook(input({ hook: { captions: 'show' }, captions }))[0]?.status).toBe('pass');
  });

  it('fails when the hook cue is missing, late, or captions never come back', () => {
    expect(checkHook(input({ hook: {}, cues: [] }))[0]?.status).toBe('fail');
    const late = [{ ...hookCue, startMs: 400 }];
    expect(checkHook(input({ hook: {}, cues: late }))[0]?.detail).toContain('starts at 400 ms');
    const none = checkHook(input({ hook: {}, captions: [caption(0, 1000)] }))[0];
    expect(none?.detail).toContain('no caption comes back after the hook');
  });
});
