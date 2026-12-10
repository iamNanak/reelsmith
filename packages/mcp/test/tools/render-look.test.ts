import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFakeReelRenderer } from '../../src/adapters/fakes/fake-reel-renderer.adapter.js';
import { createSystemClock } from '../../src/adapters/system.adapter.js';
import type { RenderRequest } from '../../src/ports/reel-renderer.port.js';
import { analyzedAndPlanned, startHarness, untilDone, type Harness } from '../harness.js';

let h: Harness;
const looks: RenderRequest['look'][] = [];

beforeEach(async () => {
  looks.length = 0;
  const fake = createFakeReelRenderer({ clock: createSystemClock() });
  h = await startHarness({
    overrides: {
      renderer: {
        render: (req) => {
          looks.push(req.look);
          return fake.render(req);
        },
      },
    },
  });
});

afterEach(async () => {
  await h.close();
});

async function finished(args: Record<string, unknown>) {
  const first = await h.call('render', args);
  return first.structured['state'] === 'succeeded'
    ? first
    : await untilDone(h, first.structured['jobId']);
}

describe('render with a social look', () => {
  it('passes the look to the renderer and says so in the reply', async () => {
    const { planId } = await analyzedAndPlanned(h);
    const done = await finished({
      planId,
      emojis: 'auto',
      transitions: 'auto',
      autoColour: 'on',
    });
    expect(done.text).toContain('look: emoji pops, auto transitions, auto colour at 0.7');
    expect(looks).toEqual([
      { emojis: 'auto', transitions: 'auto', autoColour: 'on', colourStrength: 0.7 },
    ]);
  });

  it('keeps a plain render exactly as before: no look, the same job as without the fields', async () => {
    const { planId } = await analyzedAndPlanned(h);
    const plain = await h.call('render', { planId });
    const off = await h.call('render', {
      planId,
      emojis: 'off',
      transitions: 'none',
      autoColour: 'off',
    });
    expect(off.structured['jobId']).toBe(plain.structured['jobId']);
    await untilDone(h, plain.structured['jobId']);
    expect(looks).toEqual([undefined]);
    expect(plain.text).not.toContain('look:');
  });

  it('treats another look as another render', async () => {
    const { planId } = await analyzedAndPlanned(h);
    const plain = await h.call('render', { planId });
    const pushed = await h.call('render', { planId, transitions: 'push' });
    expect(pushed.structured['jobId']).not.toBe(plain.structured['jobId']);
    const again = await h.call('render', { planId, transitions: 'push' });
    expect(again.structured['jobId']).toBe(pushed.structured['jobId']);
  });

  it('turns emojis on for overrides and stores them as code points', async () => {
    const { planId } = await analyzedAndPlanned(h);
    await finished({
      planId,
      emojiOverrides: [
        { word: 2, emoji: '🔥' },
        { word: 5, emoji: null },
      ],
    });
    expect(looks).toEqual([
      {
        emojis: 'auto',
        emojiOverrides: [
          { word: 2, emoji: '1f525' },
          { word: 5, emoji: null },
        ],
      },
    ]);
  });

  it('rejects an emoji the pack does not have, with the choices', async () => {
    const { planId } = await analyzedAndPlanned(h);
    const bad = await h.call('render', { planId, emojiOverrides: [{ word: 2, emoji: '🦄' }] });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain('EMOJI_UNKNOWN');
    expect(bad.text).toContain('🔥');
  });

  it('rejects an unknown transition kind', async () => {
    const { planId } = await analyzedAndPlanned(h);
    const bad = await h.call('render', { planId, transitions: 'spin' });
    expect(bad.isError).toBe(true);
  });
});
