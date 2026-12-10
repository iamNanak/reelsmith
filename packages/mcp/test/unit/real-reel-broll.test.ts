import { ok, type EditPlan, type Sfx } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { brollEncoderSfx } from '../../src/adapters/real/real-reel-broll.js';
import { exampleAnalysis, examplePlan } from '../fixtures.js';

const planned: Sfx = { id: 'hit', trackId: 'pop', atMs: 500, gainDb: -6 };
const entry: Sfx = { id: 'broll-pic', trackId: 'whoosh', atMs: 900, gainDb: -10 };

function withPlan(broll: boolean, sfx?: Sfx[]): EditPlan {
  const plan = examplePlan();
  return {
    ...plan,
    audio: { ...plan.audio, ...(sfx === undefined ? {} : { sfx }) },
    ...(broll
      ? {
          broll: [
            { id: 'pic', path: '/p.jpg', anchor: { startWord: 0, endWord: 1 }, layout: 'full' },
          ],
        }
      : {}),
  };
}

function engine() {
  const calls: string[] = [];
  return {
    calls,
    brollSounds: () => {
      calls.push('brollSounds');
      return Promise.resolve(ok([entry]));
    },
  };
}

describe('brollEncoderSfx', () => {
  it('opens the encoder with plan sfx followed by broll sounds', async () => {
    const e = engine();
    const result = await brollEncoderSfx(e, {
      plan: withPlan(true, [planned]),
      analysis: exampleAnalysis(),
    });
    expect(result).toEqual(ok([planned, entry]));
  });

  it('a plan without broll opens the encoder with exactly plan.audio.sfx (no call to brollSounds)', async () => {
    const e = engine();
    const plan = withPlan(false, [planned]);
    const result = await brollEncoderSfx(e, { plan, analysis: exampleAnalysis() });
    expect(result.ok && result.value).toBe(plan.audio.sfx);
    const none = await brollEncoderSfx(e, { plan: withPlan(false), analysis: exampleAnalysis() });
    expect(none.ok && none.value).toBeUndefined();
    expect(e.calls).toEqual([]);
  });
});
