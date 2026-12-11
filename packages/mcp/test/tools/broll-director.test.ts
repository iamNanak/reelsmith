import { afterEach, describe, expect, it } from 'vitest';
import { createFakeBrollLibrary } from '../../src/adapters/fakes/fake-broll-library.adapter.js';
import { FAKE_LEAD } from '../../src/adapters/fakes/fake-receipt-source.adapter.js';
import type { StoredBrollPlan } from '../../src/domain/broll-plan-record.js';
import type { BrollLibrary } from '../../src/ports/broll-library.port.js';
import type { BeatIdea } from '../../src/domain/director-types.js';
import { analyzedAndPlanned, startHarness, untilDone, type Harness } from '../harness.js';

let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

async function planned(harness: Harness) {
  const ids = await analyzedAndPlanned(harness);
  const result = await harness.call('plan_broll', { analysisId: ids.analysisId });
  return { ...ids, result, planBrollId: String(result.structured['planBrollId']) };
}

/** The saved plan with beat b2 turned into a receipt beat, as the director makes for claims. */
async function withReceiptBeat(harness: Harness, planBrollId: string): Promise<string> {
  const { work } = harness.container.services;
  const plan = await work.loadBrollPlan(planBrollId);
  if (!plan.ok) throw new Error(plan.error.message);
  const receipt = (idea: BeatIdea): BeatIdea => ({
    ...idea,
    route: 'receipt',
    treatment: 'cover',
    template: 'receipt-card',
    layout: 'full-screen',
    needs: 'a public URL',
  });
  const beats = plan.value.beats.map((b) =>
    b.id === 'b2' && b.idea !== undefined
      ? { ...b, treatment: 'cover' as const, idea: receipt(b.idea) }
      : b,
  );
  const id = 'bp-00000000000000aa';
  await work.saveBrollPlan({ ...plan.value, id, beats } satisfies StoredBrollPlan);
  return id;
}

describe('plan_broll', () => {
  it('returns a director table that opens and closes on the speaker, with generate off', async () => {
    h = await startHarness();
    const { result, planBrollId } = await planned(h);
    expect(result.isError).toBe(false);
    expect(planBrollId).toMatch(/^bp-[0-9a-f]{16}$/u);
    expect(result.text).toContain(
      '| beat | time (s) | words | treatment | route | on screen | timing | why |',
    );
    expect(result.text).toMatch(/\| b1 \|[^\n]*\| speaker \|[^\n]*the opening/u);
    expect(result.text).toMatch(/\| b2 \|[^\n]*\| overlay \| own-graphic \| key-word lower-plate/u);
    expect(result.text).toMatch(/\| b3 \|[^\n]*\| speaker \|[^\n]*the close/u);
    expect(result.text).toContain(
      'generate (AI image or video B-roll): available later; off, never chosen.',
    );
    expect(result.text).not.toMatch(/\| generate \|/u);
    expect(result.text).toContain(
      `source_broll { planBrollId: "${planBrollId}", approve: [{ id: "b2" }] }`,
    );
  });

  it('plans clear of the plan’s cuts and visuals, and says when nothing can be shown', async () => {
    h = await startHarness();
    const { analysisId, planId } = await analyzedAndPlanned(h);
    const result = await h.call('plan_broll', { analysisId, planId });
    expect(result.text).toContain(`planId: ${planId}`);
    expect(result.text).toContain('nothing in this clip can be shown without guessing');
    const unknown = await h.call('plan_broll', { analysisId: 'an-nope' });
    expect(unknown.text).toContain('ANALYSIS_NOT_FOUND');
  });
});

describe('plan_broll documentary', () => {
  it('opens on a split, and its stages go in with revise and show in check_broll', async () => {
    h = await startHarness();
    const { analysisId, planId } = await analyzedAndPlanned(h);
    const result = await h.call('plan_broll', { analysisId, planId, cadence: 'documentary' });
    expect(result.isError).toBe(false);
    expect(result.text).toMatch(/\| b1 \|[^\n]*\| split \|[^\n]*the hook/u);
    expect(result.text).not.toMatch(/\| stage \|[^\n]*\| the speaker \|/u);
    const planned = (result.structured['stages'] ?? []) as { id: string }[];
    // This short script has no card, so no stage: add one by hand to go through revise.
    const stages =
      planned.length > 0 ? planned : [{ id: 'stage-x', anchor: { startWord: 9, endWord: 12 } }];
    const revised = await h.call('revise', {
      planId,
      commands: stages.map((stage) => ({ op: 'add_stage', stage })),
    });
    expect(revised.isError).toBe(false);
    const checked = await h.call('check_broll', { planId: String(revised.structured['planId']) });
    expect(checked.text).toContain(stages[0]?.id ?? '-');
    expect(checked.text).not.toContain('COVERS_BACK_TO_BACK');
  });
});

describe('source_broll', () => {
  it('searches for one picture beat at a time', async () => {
    let running = 0;
    let most = 0;
    const fake = createFakeBrollLibrary();
    const broll: BrollLibrary = {
      ...fake,
      search: async (query, options) => {
        running += 1;
        most = Math.max(most, running);
        await new Promise((done) => setTimeout(done, 20));
        running -= 1;
        return fake.search(query, options);
      },
    };
    h = await startHarness({ overrides: { broll } });
    const { planBrollId } = await planned(h);
    const result = await h.call('source_broll', {
      planBrollId,
      approve: [
        { id: 'b1', alt: 1 },
        { id: 'b1', alt: 1 },
      ],
    });
    expect(result.isError).toBe(false);
    expect(most).toBe(1);
  });

  it('builds a ready add_visual for a graphic and pictures to pick for a stock beat', async () => {
    h = await startHarness();
    const { planBrollId } = await planned(h);
    const result = await h.call('source_broll', {
      planBrollId,
      approve: [{ id: 'b2' }, { id: 'b1', alt: 1 }],
    });
    expect(result.isError).toBe(false);
    expect(result.text).toContain('b2 own-graphic key-word: ready');
    expect(result.text).toContain('b1 stock photo: pick');
    const commands = result.structured['commands'] as {
      op: string;
      visual: Record<string, unknown>;
    }[];
    expect(commands).toHaveLength(1);
    expect(commands[0]?.visual).toMatchObject({
      id: 'broll-b2',
      template: 'key-word',
      layout: 'lower-plate',
      theme: 'style-default',
    });
    expect(result.structured['picks']).toEqual([
      expect.objectContaining({ layout: 'full-screen' }),
    ]);
    expect(result.images.length).toBeGreaterThan(0);
  });

  it('sources an opening split beat with a pick per picture and the add_broll to place it', async () => {
    h = await startHarness();
    const ids = await analyzedAndPlanned(h);
    const plan = await h.call('plan_broll', { analysisId: ids.analysisId, cadence: 'dense' });
    expect(plan.text).toContain('split');
    const result = await h.call('source_broll', {
      planBrollId: String(plan.structured['planBrollId']),
      approve: [{ id: 'b1' }],
      perBeat: 1,
    });
    expect(result.text).toContain('b1 stock split-top: pick');
    expect(result.text).toContain('add_broll { layout: "split-top"');
    expect(result.structured['picks']).toHaveLength(2);
  });

  it('searches a stricter query when the agent gives one, and says what each picture names', async () => {
    h = await startHarness();
    const { planBrollId } = await planned(h);
    const result = await h.call('source_broll', {
      planBrollId,
      approve: [{ id: 'b1', alt: 1, query: 'store shelves' }],
    });
    expect(result.text).toContain('b1 stock photo: pick (searched "store shelves")');
    expect(result.text).toContain('[names 2 of the words]');
    expect(result.images).toHaveLength(3);
  });

  it('turns a public link into a receipt card with provenance, and never invents one', async () => {
    h = await startHarness();
    const id = await withReceiptBeat(h, (await planned(h)).planBrollId);
    const needs = await h.call('source_broll', { planBrollId: id, approve: [{ id: 'b2' }] });
    expect(needs.text).toContain('b2 receipt receipt-card: needs');
    const down = await h.call('source_broll', {
      planBrollId: id,
      approve: [{ id: 'b2', url: 'https://news.down/story' }],
    });
    expect(down.text).toContain('b2 receipt receipt-card: failed');
    expect(down.structured['commands']).toEqual([]);
    const got = await h.call('source_broll', {
      planBrollId: id,
      approve: [{ id: 'b2', url: 'https://x.com/studio/status/1' }],
    });
    expect(got.text).toContain(
      'receipt: X, Studio @studio, 2026-01-01 (oembed) https://x.com/studio/status/1; record /fake/receipts/x.com.json',
    );
    const [command] = got.structured['commands'] as { visual: Record<string, unknown> }[];
    expect(command?.visual).toMatchObject({
      template: 'receipt-card',
      layout: 'full-screen',
      theme: 'cover',
      data: {
        kind: 'post',
        text: 'Our film opens nationwide today.',
        url: 'x.com',
        date: '1 Jan 2026',
      },
    });
  });

  it('quotes the story under a news headline, in the page’s own words', async () => {
    h = await startHarness();
    const id = await withReceiptBeat(h, (await planned(h)).planBrollId);
    const got = await h.call('source_broll', {
      planBrollId: id,
      approve: [{ id: 'b2', url: 'https://news.example/story' }],
    });
    const [command] = got.structured['commands'] as { visual: { data: Record<string, unknown> } }[];
    const { data } = command?.visual ?? { data: {} };
    expect(data).toMatchObject({ kind: 'headline', text: 'AI film earns a theatrical permit' });
    const quoted = String(data['excerpt']).replace(/…$/u, '');
    expect(quoted.length).toBeGreaterThan(20);
    expect(FAKE_LEAD).toContain(quoted);
  });

  it('renders a pasted chat without names and refuses unknown beats', async () => {
    h = await startHarness();
    const id = await withReceiptBeat(h, (await planned(h)).planBrollId);
    const chat = { messages: [{ author: 'someone', text: 'It shipped!' }] };
    const got = await h.call('source_broll', { planBrollId: id, approve: [{ id: 'b2', chat }] });
    const [command] = got.structured['commands'] as { visual: { data: Record<string, unknown> } }[];
    expect(command?.visual.data).toMatchObject({
      kind: 'chat',
      messages: [{ text: 'It shipped!' }],
    });
    const bad = await h.call('source_broll', { planBrollId: id, approve: [{ id: 'b9' }] });
    expect(bad.text).toContain('BROLL_BEAT_UNKNOWN');
    const missing = await h.call('source_broll', {
      planBrollId: 'bp-0000000000000000',
      approve: [{ id: 'b1' }],
    });
    expect(missing.text).toContain('BROLL_PLAN_NOT_FOUND');
  });
});

describe('check_broll', () => {
  it('flags a see-through full-screen card, then shows a contact sheet of the render', async () => {
    h = await startHarness();
    const { clipPath, analysisId } = await analyzedAndPlanned(h);
    const visual = {
      id: 'v1',
      template: 'key-word',
      anchor: { startWord: 9, endWord: 12 },
      layout: 'full-screen',
      data: { word: 'hundred' },
    };
    const plannedCard = await h.call('plan_edit', {
      plan: h.plan(clipPath, analysisId, { visuals: [visual] }),
    });
    const planId = String(plannedCard.structured['planId']);
    const checked = await h.call('check_broll', { planId });
    expect(checked.text).toContain('COVER_SHOWS_SPEAKER');
    expect(checked.text).toContain('cover v1 key-word');
    const opaque = await h.call('plan_edit', {
      plan: h.plan(clipPath, analysisId, { visuals: [{ ...visual, theme: 'cover' }] }),
    });
    expect(opaque.isError).toBe(false);
    const fixed = await h.call('check_broll', { planId: String(opaque.structured['planId']) });
    expect(fixed.text).not.toContain('COVER_SHOWS_SPEAKER');
    const render = await h.call('render', { planId });
    await untilDone(h, render.structured['jobId']);
    const sheet = await h.call('check_broll', {
      planId,
      jobId: render.structured['jobId'],
      frames: 4,
    });
    expect(sheet.isError).toBe(false);
    expect(sheet.text).toMatch(/contact sheet: \d+ frames, one a second/u);
    expect(sheet.images.length).toBeGreaterThan(0);
  });
});
