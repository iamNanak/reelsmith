import { afterEach, describe, expect, it } from 'vitest';
import { createFakeReelRenderer } from '../../src/adapters/fakes/fake-reel-renderer.adapter.js';
import { createSystemClock } from '../../src/adapters/system.adapter.js';
import type { RenderRequest } from '../../src/ports/reel-renderer.port.js';
import { analyzedAndPlanned, startHarness, untilDone, type Harness } from '../harness.js';

let h: Harness;
let seen: RenderRequest[];

async function start(): Promise<Harness> {
  seen = [];
  const fake = createFakeReelRenderer({ clock: createSystemClock() });
  return startHarness({
    overrides: {
      renderer: {
        render: (req) => {
          seen.push(req);
          return fake.render(req);
        },
      },
    },
  });
}

afterEach(async () => {
  await h.close();
});

async function rendered(args: Record<string, unknown>) {
  const first = await h.call('render', args);
  return first.structured['state'] === 'succeeded'
    ? first
    : untilDone(h, first.structured['jobId']);
}

describe('render sound options', () => {
  it('cleans the voice and bleeps a custom word, masking it in the captions', async () => {
    h = await start();
    const { planId } = await analyzedAndPlanned(h);
    const done = await rendered({
      planId,
      enhanceAudio: 'standard',
      censor: { words: ['store'], defaultList: false },
    });
    expect(done.text).toContain('voice: cleaned up (standard)');
    expect(done.text).toContain('censored (bleep, captions masked): 1 word: 7 "s****."');
    expect(done.structured['voice']).toEqual({
      enhance: 'standard',
      censor: { mode: 'bleep', words: [{ word: 7, text: 's****.' }] },
    });
    const req = seen[0];
    expect(req?.voice?.enhance).toBe('standard');
    expect(req?.voice?.censor?.mode).toBe('bleep');
    expect(req?.voice?.censor?.ranges).toHaveLength(1);
    expect(req?.plan.captions.overrides).toContainEqual({ word: 7, text: 's****.' });
  });

  it('keeps a job per option set: same options reuse it, other options render anew', async () => {
    h = await start();
    const { planId } = await analyzedAndPlanned(h);
    const plain = await rendered({ planId });
    const clean = await rendered({ planId, enhanceAudio: 'light' });
    const again = await h.call('render', { planId, enhanceAudio: 'light' });
    const off = await h.call('render', { planId, enhanceAudio: 'off' });
    expect(clean.structured['jobId']).not.toBe(plain.structured['jobId']);
    expect(again.structured['jobId']).toBe(clean.structured['jobId']);
    expect(off.structured['jobId']).toBe(plain.structured['jobId']);
    expect(seen.map((req) => req.voice)).toEqual([undefined, { enhance: 'light' }]);
  });

  it('warns when no kept word is on the censor list', async () => {
    h = await start();
    const { planId } = await analyzedAndPlanned(h);
    const done = await rendered({ planId, censor: { words: ['zebra'], defaultList: false } });
    expect(done.isError).toBe(false);
    expect(done.text).toContain('CENSOR_NO_MATCH');
    expect(seen[0]?.voice).toBeUndefined();
  });

  it('refuses a censor entry with spaces', async () => {
    h = await start();
    const { planId } = await analyzedAndPlanned(h);
    const done = await h.call('render', { planId, censor: { words: ['two words'] } });
    expect(done.isError).toBe(true);
    expect(done.text).toContain('one word, no spaces');
  });
});
