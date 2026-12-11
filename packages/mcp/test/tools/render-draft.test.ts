import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Adapters } from '../../src/container.js';
import { analyzedAndPlanned, startHarness, type Harness } from '../harness.js';

let h: Harness;

beforeEach(async () => {
  h = await startHarness();
});

afterEach(async () => {
  await h.close();
});

describe('render_draft', () => {
  it('drafts a window and names the files', async () => {
    const { planId } = await analyzedAndPlanned(h);
    const r = await h.call('render_draft', { planId, startMs: 0, endMs: 2000 });
    expect(r.isError).toBe(false);
    expect(r.structured).toMatchObject({
      firstFrame: 0,
      startMs: 0,
      cached: false,
      audioMime: 'audio/mp4; codecs="mp4a.40.2"',
      audioPrimingSec: 0.044,
      fps: 15,
    });
    expect(String(r.structured['mime'])).toContain('video/mp4');
    expect(String(r.structured['videoPath'])).toMatch(/drafts[\\/]v-[0-9a-f]{24}\.mp4$/u);
    expect(String(r.structured['audioPath'])).toMatch(/drafts[\\/]a-[0-9a-f]{24}\.m4a$/u);
    expect(String(r.structured['videoPath']).startsWith(h.home)).toBe(true);
    expect(r.text).toMatch(/^frames: 30 from frame 0 at 15 fps \(0\.000–2\.000 s\)$/mu);
    expect(r.text).toMatch(/^next: /mu);
  });

  it('the same call again is cached', async () => {
    const { planId } = await analyzedAndPlanned(h);
    await h.call('render_draft', { planId, startMs: 0, endMs: 2000 });
    const r = await h.call('render_draft', { planId, startMs: 0, endMs: 2000 });
    expect(r.structured).toMatchObject({ cached: true });
    expect(r.text).toMatch(/^cached: yes$/mu);
  });

  it('without audio, answers the window alone', async () => {
    const { planId } = await analyzedAndPlanned(h);
    const r = await h.call('render_draft', { planId, startMs: 0, endMs: 2000, audio: false });
    expect(r.isError).toBe(false);
    expect(r.structured['audioPath']).toBeUndefined();
  });

  it('a window past the end is DRAFT_OUT_OF_RANGE with a hint', async () => {
    const { planId } = await analyzedAndPlanned(h);
    const r = await h.call('render_draft', { planId, startMs: 600_000, endMs: 602_000 });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('DRAFT_OUT_OF_RANGE');
    expect(r.text).toContain('at most 10 s');
  });

  it('an unknown planId is the same error render gives', async () => {
    const r = await h.call('render_draft', { planId: 'pl-nope', startMs: 0, endMs: 2000 });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('PLAN_NOT_FOUND');
  });
});

describe('render_draft without a draft engine', () => {
  it('answers DRAFT_UNAVAILABLE', async () => {
    // An engine without a draft renderer (exactOptionalPropertyTypes needs the cast to say so).
    const none = { draftRenderer: undefined } as unknown as Partial<Adapters>;
    const bare = await startHarness({ overrides: none });
    try {
      const { planId } = await analyzedAndPlanned(bare);
      const r = await bare.call('render_draft', { planId, startMs: 0, endMs: 2000 });
      expect(r.isError).toBe(true);
      expect(r.text).toContain('DRAFT_UNAVAILABLE');
    } finally {
      await bare.close();
    }
  });
});

describe('render_draft after the server stops', () => {
  it('answers ABORTED: stop() ends the drafts', async () => {
    const stopped = await startHarness();
    try {
      const { planId } = await analyzedAndPlanned(stopped);
      await stopped.container.stop();
      const r = await stopped.call('render_draft', { planId, startMs: 0, endMs: 2000 });
      expect(r.isError).toBe(true);
      expect(r.text).toContain('ABORTED');
    } finally {
      await stopped.close();
    }
  });
});
