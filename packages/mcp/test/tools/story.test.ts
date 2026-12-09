import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { BackdropMaker } from '../../src/ports/backdrop-maker.port.js';
import { createFakeBackdropMaker } from '../../src/adapters/fakes/fake-backdrop-maker.adapter.js';
import { startHarness, untilDone, type Harness } from '../harness.js';

let h: Harness;

afterEach(async () => {
  await h.close();
});

const SCRIPT =
  'Sleep is a superpower. In 2019, adults slept 6 hours a night; by 2026, that fell 12%. Three habits fix it: dim lights, cool rooms, no screens.';

/** A BackdropMaker that records every request it gets. */
function recording(): { maker: BackdropMaker; colours: (readonly string[])[] } {
  const inner = createFakeBackdropMaker();
  const colours: (readonly string[])[] = [];
  return {
    colours,
    maker: {
      make: (req) => {
        colours.push(req.colors);
        return inner.make(req);
      },
    },
  };
}

describe('story', () => {
  it('turns a script into an analysis, a backdrop, visual moments and a starter plan', async () => {
    h = await startHarness();
    const told = await h.call('story', { script: SCRIPT, title: 'Why sleep matters' });
    expect(told.isError).toBe(false);
    const analysisId = String(told.structured['analysisId']);
    expect(analysisId).toMatch(/^story-[a-f0-9]{16}$/);
    const backdrop = String(told.structured['backdropPath']);
    expect(backdrop).toBe(join(h.home, '.work', analysisId, 'Why sleep matters.mp4'));
    expect(existsSync(backdrop)).toBe(true);
    expect(told.text).toContain('[0.5s] 0:Sleep 1:is 2:a 3:superpower.');
    expect(told.text).toContain('fixed reading pace (reading-pace-160wpm)');
    expect(told.structured['timing']).toBe('reading-pace-160wpm');
    const moments = told.structured['moments'] as { template: string }[];
    expect(moments.length).toBeGreaterThan(0);
    expect(told.text).toContain('templates:');
    expect(told.structured['starterPlan']).toMatchObject({
      source: { kind: 'clip', path: backdrop, analysisId },
      style: { id: 'billboard', slots: {} },
      captions: { enabled: true },
    });
    const style = (told.structured['starterPlan'] as { style: { slots: unknown } }).style;
    expect(style.slots).toEqual({ hook: { text: 'Why sleep matters' } });
  });

  it('feeds plan_edit, render and look like any analysed clip', async () => {
    h = await startHarness();
    const told = await h.call('story', { script: SCRIPT, title: 'Sleep' });
    const plan = told.structured['starterPlan'] as Record<string, unknown>;
    const planned = await h.call('plan_edit', { plan: { ...plan, canvases: ['9:16', '16:9'] } });
    expect(planned.isError).toBe(false);
    expect(planned.text).not.toContain('NO_SPEECH');
    const rendered = await h.call('render', { planId: String(planned.structured['planId']) });
    expect(rendered.structured).toMatchObject({ state: 'succeeded' });
    expect(rendered.structured['outputPath']).toBe(join(h.home, 'Sleep.mp4'));
    const analysis = JSON.parse(
      await readFile(
        join(h.home, '.work', String(told.structured['analysisId']), 'analysis.json'),
        'utf8',
      ),
    ) as {
      analysis: { masks: unknown; faces: unknown; suggestedCuts: unknown[]; speech: unknown[] };
    };
    expect(analysis.analysis).toMatchObject({ masks: { person: 'none' }, faces: 'none' });
    expect(analysis.analysis.suggestedCuts).toEqual([]);
    expect(analysis.analysis.speech).toEqual([]);
  });

  it('takes a translation like any analysed clip: plan_edit, revise, render (B26)', async () => {
    h = await startHarness();
    const told = await h.call('story', { script: SCRIPT, title: 'Sleep' });
    const plan = told.structured['starterPlan'] as { captions?: Record<string, unknown> };
    const translation = {
      lang: 'hi',
      segments: [{ startWord: 0, endWord: 2, text: 'नींद एक महाशक्ति है' }],
    };
    const captions = { ...plan.captions, translation };
    const planned = await h.call('plan_edit', { plan: { ...plan, captions } });
    expect(planned.isError).toBe(false);
    const revised = await h.call('revise', {
      planId: String(planned.structured['planId']),
      commands: [{ op: 'set_caption_translation_show', show: false }],
    });
    expect(revised.structured['changes']).toEqual([
      'captions: translation hi, 1 segment, subtitle file only',
    ]);
    const rendered = await h.call('render', { planId: String(revised.structured['planId']) });
    expect(rendered.structured).toMatchObject({ state: 'succeeded' });
  });

  it('gives the same story the same analysis, and a new pace a new one', async () => {
    h = await startHarness();
    const first = await h.call('story', { script: SCRIPT });
    const again = await h.call('story', { script: SCRIPT });
    const faster = await h.call('story', { script: SCRIPT, pace: 200 });
    expect(again.structured['analysisId']).toBe(first.structured['analysisId']);
    expect(faster.structured['analysisId']).not.toBe(first.structured['analysisId']);
    expect(faster.structured['timing']).toBe('reading-pace-200wpm');
    expect(Number(faster.structured['durationMs'])).toBeLessThan(
      Number(first.structured['durationMs']),
    );
  });

  it('colours the backdrop from the style, the same way every time', async () => {
    const backdrops = recording();
    h = await startHarness({ overrides: { backdrops: backdrops.maker } });
    await h.call('story', { script: 'One. Two.' });
    await h.call('story', { script: 'One. Two.', styleId: 'billboard' });
    expect(backdrops.colours[0]).toEqual(['#0b1026', '#3a1c71', '#0e7c86']);
    expect(backdrops.colours[1]).toHaveLength(3);
  });

  it('times the words from the voiceover when one is given', async () => {
    h = await startHarness();
    const voiceoverPath = await h.clip('voice.m4a');
    const told = await h.call('story', { script: SCRIPT, voiceoverPath });
    expect(told.isError).toBe(false);
    expect(told.structured['timing']).toBe('voiceover');
    expect(String(told.structured['analysisId'])).toMatch(/^an-/);
    expect(told.text).toContain('timed from your voiceover');
    const stored = JSON.parse(
      await readFile(
        join(h.home, '.work', String(told.structured['analysisId']), 'analysis.json'),
        'utf8',
      ),
    ) as { analysis: { masks: unknown; faces: unknown } };
    expect(stored.analysis).toMatchObject({ masks: { person: 'none' }, faces: 'none' });
  });
});

describe('story: problems', () => {
  it('says what is wrong before any work starts', async () => {
    h = await startHarness();
    const cases: [Record<string, unknown>, string][] = [
      [{ script: '  🚀 — ' }, 'SCRIPT_EMPTY'],
      [{ script: Array(2001).fill('word').join(' ') }, 'SCRIPT_TOO_LONG'],
      [{ script: Array(600).fill('word').join(' ') }, 'STORY_TOO_LONG'],
      [{ script: 'Hello.', styleId: 'nope' }, 'STYLE_NOT_FOUND'],
      [{ script: 'Hello.', voiceoverPath: '~/missing.m4a' }, 'CLIP_NOT_FOUND'],
      [{ script: 'Hello.', voiceoverPath: 'relative.m4a' }, 'PATH_RELATIVE'],
    ];
    for (const [args, code] of cases) {
      const result = await h.call('story', args);
      expect(result.isError).toBe(true);
      expect(result.text).toContain(code);
    }
  });

  it('rejects a pace outside 120–220 at the tool boundary', async () => {
    h = await startHarness();
    const result = await h.call('story', { script: 'Hello.', pace: 300 });
    expect(result.isError).toBe(true);
  });

  it('hands back a job past the wait budget, and job_status says how to collect it', async () => {
    const inner = createFakeBackdropMaker();
    const slow: BackdropMaker = {
      make: async (req) => {
        await new Promise((resolve) => setTimeout(resolve, 150));
        return inner.make(req);
      },
    };
    h = await startHarness({ waitMs: 10, overrides: { backdrops: slow } });
    const started = await h.call('story', { script: 'Hello there.' });
    expect(started.structured).toMatchObject({ kind: 'story' });
    const jobId = String(started.structured['jobId']);
    expect(jobId).toMatch(/^sj-/);
    const done = await untilDone(h, jobId);
    expect(done.structured).toMatchObject({ state: 'succeeded' });
    expect(done.text).toContain('call story again with the same arguments');
  });
});
