import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { engineError, err, ok } from '@reelsmith/schema';
import { afterEach, describe, expect, it } from 'vitest';
import { createFakeBrollLibrary } from '../../src/adapters/fakes/fake-broll-library.adapter.js';
import type { BrollLibrary } from '../../src/ports/broll-library.port.js';
import { analyzedAndPlanned, startHarness, type Harness } from '../harness.js';
import { JPEG } from '../support/fake-http.js';

let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

async function analyzed(harness: Harness): Promise<string> {
  const clipPath = await harness.clip('take1.mov');
  return String((await harness.call('analyze', { clipPath })).structured['analysisId']);
}

describe('find_broll', () => {
  it('finds lines worth a picture and CC0 candidates with previews', async () => {
    h = await startHarness();
    const analysisId = await analyzed(h);
    const result = await h.call('find_broll', { analysisId });
    expect(result.isError).toBe(false);
    expect(result.text).toContain(`analysisId: ${analysisId}`);
    expect(result.text).toMatch(/1\. words 7–7 "store" search "store" \(a thing you can show\)/u);
    expect(result.text).toContain(
      'a. openverse:fake-store-1 "store 1" by Fake Creator, CC0 1.0, 1024x683 wide → split',
    );
    expect(result.text).toContain('next: call get_broll with picks');
    expect(result.images).toHaveLength(2);
    expect(result.texts).toContain('1a. store 1 (openverse:fake-store-1)');
    const moments = result.structured['moments'] as { candidates: unknown[] }[];
    expect(moments[0]?.candidates).toHaveLength(3);
  });

  it("searches the agent's own words for its own lines, without previews when asked", async () => {
    h = await startHarness();
    const analysisId = await analyzed(h);
    const searches = [{ startWord: 9, endWord: 12, query: 'parcel boxes' }];
    const result = await h.call('find_broll', {
      analysisId,
      searches,
      perMoment: 1,
      previews: false,
    });
    expect(result.text).toContain(
      'words 9–12 "your first hundred orders" search "parcel boxes" (your search)',
    );
    expect(result.images).toHaveLength(0);
    const bad = await h.call('find_broll', {
      analysisId,
      searches: [{ startWord: 3, endWord: 99, query: 'x y' }],
    });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain('BROLL_BAD_WORDS');
  });

  it('says why when the analysis is unknown or every search failed', async () => {
    const down: BrollLibrary = {
      ...createFakeBrollLibrary(),
      search: () =>
        Promise.resolve(
          err(engineError('BROLL_SEARCH_FAILED', 'Could not reach api.openverse.org: ENOTFOUND.')),
        ),
    };
    h = await startHarness({ overrides: { broll: down } });
    const unknown = await h.call('find_broll', { analysisId: 'an-nope' });
    expect(unknown.text).toContain('ANALYSIS_NOT_FOUND');
    const failed = await h.call('find_broll', { analysisId: await analyzed(h) });
    expect(failed.isError).toBe(true);
    expect(failed.text).toContain('BROLL_SEARCH_FAILED: Could not reach api.openverse.org');
    expect(failed.text).toContain('hint: Check the internet connection');
  });
});

describe('get_broll', () => {
  it('fetches picked pictures and returns photo visuals and the revise commands', async () => {
    h = await startHarness();
    const picks = [
      { id: 'openverse:fake-store-1', startWord: 7, endWord: 7 },
      { id: 'openverse:fake-store-2', startWord: 12, endWord: 14, move: 'pan-left' },
    ];
    const result = await h.call('get_broll', { picks });
    expect(result.isError).toBe(false);
    expect(result.text).toContain('B-roll (2 of 2):');
    expect(result.text).toContain('openverse:fake-store-1 (words 7–7) → /fake/broll/store-1.jpg');
    expect(result.text).toContain(
      'CC0 1.0 by Fake Creator, from https://example.org/store/1; split, push-in',
    );
    expect(result.text).toContain('full-screen, pan-left');
    expect(result.structured['commands']).toMatchObject([
      { op: 'add_visual', visual: { id: 'broll-7', template: 'photo', layout: 'split' } },
      {
        op: 'add_visual',
        visual: { id: 'broll-12', layout: 'full-screen', data: { move: 'pan-left' } },
      },
    ]);
  });

  it('frames a wide pick on white and refuses one it would enlarge past 1.3x', async () => {
    h = await startHarness();
    const picks = [
      { id: 'openverse:fake-store-1', startWord: 7, endWord: 7, frame: 'wide' },
      { id: 'openverse:fake-store-2', startWord: 12, endWord: 14, frame: 'wide' },
    ];
    const result = await h.call('get_broll', { picks });
    expect(result.structured['commands']).toMatchObject([
      { op: 'add_visual', visual: { layout: 'full-screen', data: { frame: 'wide' } } },
    ]);
    expect(result.text).toContain('BROLL_TOO_SMALL');
  });

  it('keeps a pinned pick on its words, featured word or not', async () => {
    h = await startHarness();
    const { planId } = await analyzedAndPlanned(h);
    const result = await h.call('get_broll', {
      planId,
      picks: [{ id: 'openverse:fake-store-1', startWord: 12, endWord: 14, pin: true }],
    });
    expect(result.structured['commands']).toMatchObject([
      { op: 'add_visual', visual: { anchor: { startWord: 12, endWord: 14 } } },
    ]);
  });

  it('slides a pick off a featured word of the plan, and says so', async () => {
    h = await startHarness();
    const { planId } = await analyzedAndPlanned(h);
    // The example plan features word 12 ("orders") and cuts the pause after it.
    const result = await h.call('get_broll', {
      planId,
      picks: [{ id: 'openverse:fake-store-1', startWord: 12, endWord: 14 }],
    });
    expect(result.isError, result.text).toBe(false);
    expect(result.text).toContain('(words 15–17 (moved from words 12–14');
    expect(result.structured['commands']).toMatchObject([
      { op: 'add_visual', visual: { id: 'broll-15', anchor: { startWord: 15, endWord: 17 } } },
    ]);
  });

  it('turns a clip from the folder into a muted video visual from its liveliest part', async () => {
    h = await startHarness();
    const analysisId = await analyzed(h);
    const picks = [{ id: 'folder:street.mp4', startWord: 7, endWord: 9 }];
    const result = await h.call('get_broll', { picks, analysisId });
    expect(result.isError).toBe(false);
    expect(result.text).toContain('folder:street.mp4 (words 7–9) → /fake/broll/street.mp4');
    expect(result.text).toContain('your own; split, video from 1500 ms');
    expect(result.structured['commands']).toMatchObject([
      {
        op: 'add_visual',
        visual: {
          id: 'broll-7',
          template: 'video',
          layout: 'split',
          data: { video: '/fake/broll/street.mp4', startMs: 1500 },
        },
      },
    ]);
  });

  it('says when a clip is shorter than its line', async () => {
    h = await startHarness();
    const analysisId = await analyzed(h);
    const words = (
      await h.call('get_broll', {
        picks: [{ id: 'folder:long-line.mp4', startWord: 0, endWord: 19 }],
        analysisId,
      })
    ).text;
    expect(words).toContain('the clip is 8.0 s, the line 8.3 s: its last frame holds');
  });

  it('lists a pick that failed and fails only when none worked', async () => {
    h = await startHarness();
    const some = await h.call('get_broll', {
      picks: [
        { id: 'openverse:fake-store-1', startWord: 7, endWord: 7 },
        { id: 'pexels:1', startWord: 9, endWord: 9 },
      ],
    });
    expect(some.text).toContain('B-roll (1 of 2):');
    expect(some.text).toContain('pexels:1 (words 9–9): BROLL_UNKNOWN');
    const none = await h.call('get_broll', {
      picks: [{ id: 'pexels:1', startWord: 9, endWord: 9 }],
    });
    expect(none.isError).toBe(true);
    expect(none.text).toContain('BROLL_UNKNOWN');
  });

  it('gives visuals that revise adds and plan checks accept, image on disk', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'rs-pic-'));
    const picture = join(dir, 'store.jpg');
    await writeFile(picture, JPEG);
    const fake = createFakeBrollLibrary();
    const onDisk: BrollLibrary = {
      ...fake,
      fetch: async (id, options) => {
        const got = await fake.fetch(id, options);
        return got.ok ? ok({ ...got.value, path: picture }) : got;
      },
    };
    h = await startHarness({ overrides: { broll: onDisk } });
    const { planId } = await analyzedAndPlanned(h);
    const got = await h.call('get_broll', {
      picks: [{ id: 'openverse:fake-store-1', startWord: 7, endWord: 7 }],
    });
    const revised = await h.call('revise', { planId, commands: got.structured['commands'] });
    expect(revised.isError).toBe(false);
    const issues = (revised.structured['issues'] ?? []) as { code: string }[];
    expect(issues.map((i) => i.code)).not.toContain('VISUAL_IMAGE_MISSING');
  });
});

describe('B-roll by default', () => {
  it('the server instructions and edit_reel ask for planned B-roll on reels over 20 s, clear of the hook', async () => {
    h = await startHarness();
    expect(h.client.getInstructions()).toContain(
      'B-roll: on a reel over 20 s, plan → approve → source → place → check.',
    );
    expect(h.client.getInstructions()).toContain('find_broll and get_broll still work alone');
    const prompt = await h.client.getPrompt({ name: 'edit_reel', arguments: {} });
    const message = prompt.messages[0];
    const text = message?.content.type === 'text' ? message.content.text : '';
    expect(text).toContain('On a reel over 20 s add B-roll, plan first: plan_broll');
    expect(text).toContain('wait for their approval');
    expect(text).toContain('7. check_broll (planId, jobId)');
    expect(text).toContain('never cover the first 2 s');
  });
});
