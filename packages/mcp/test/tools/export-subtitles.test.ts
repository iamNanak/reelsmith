import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { engineError, err } from '@reelsmith/schema';
import { afterEach, describe, expect, it } from 'vitest';
import { createFakeReelRenderer } from '../../src/adapters/fakes/fake-reel-renderer.adapter.js';
import { createSystemClock } from '../../src/adapters/system.adapter.js';
import { createFakeSubtitleMaker } from '../../src/adapters/fakes/fake-subtitle-maker.adapter.js';
import { createRenderSubtitleMaker } from '../../src/adapters/real/render-subtitle-maker.adapter.js';
import { exampleAnalysis } from '../fixtures.js';
import { analyzedAndPlanned, startHarness, untilDone, type Harness } from '../harness.js';

const clock = createSystemClock();
let h: Harness;

afterEach(async () => {
  await h.close();
});

const real = { subtitleMaker: createRenderSubtitleMaker() };

async function renderDone(over: Record<string, unknown> = {}) {
  const { planId } = await analyzedAndPlanned(h, over);
  const started = await h.call('render', { planId });
  return untilDone(h, started.structured['jobId']);
}

function files(outcome: { structured: Record<string, unknown> }) {
  return outcome.structured['subtitles'] as { format: string; path: string }[];
}

describe('export_subtitles', () => {
  it('writes take.srt beside the reel with the spoken words and says where', async () => {
    h = await startHarness({ overrides: real });
    const done = await renderDone();
    const reel = String(done.structured['outputPath']);
    const out = await h.call('export_subtitles', { jobId: done.structured['jobId'] });
    expect(out.isError).toBe(false);
    const srt = reel.replace(/\.mp4$/, '.srt');
    expect(files(out)).toEqual([{ format: 'srt', path: srt }]);
    expect(out.text).toContain(`subtitles: ${srt}`);
    expect(out.text).toContain('YouTube: SRT or VTT. LinkedIn: SRT.');
    expect(out.text).not.toContain('Facebook');
    const text = await readFile(srt, 'utf8');
    expect(text).toMatch(/^1\r\n00:00:00,\d{3} --> /);
    expect(text).toContain('Nobody');
  });

  it('masks the words the render censored, so the subtitles match the reel', async () => {
    h = await startHarness({ overrides: real });
    const { planId } = await analyzedAndPlanned(h);
    const started = await h.call('render', { planId, censor: { words: ['store'] } });
    const done = await untilDone(h, started.structured['jobId']);
    const out = await h.call('export_subtitles', { jobId: done.structured['jobId'] });
    const text = await readFile(files(out)[0]?.path ?? '', 'utf8');
    expect(text).toContain('s****.');
    expect(text).not.toMatch(/\bstore\b/i);
  });

  it('writes both formats when asked, once each, and nothing else', async () => {
    h = await startHarness({ overrides: real });
    const done = await renderDone();
    const out = await h.call('export_subtitles', {
      jobId: done.structured['jobId'],
      formats: ['vtt', 'srt', 'vtt'],
    });
    expect(files(out).map((file) => file.format)).toEqual(['vtt', 'srt']);
    expect((await readFile(files(out)[0]?.path ?? '', 'utf8')).startsWith('WEBVTT')).toBe(true);
    const names = (await readdir(h.home)).filter((name) => /\.(srt|vtt)$/.test(name));
    expect(names).toHaveLength(2);
  });

  it('S7: still writes the file when captions are switched off', async () => {
    h = await startHarness({ overrides: real });
    const done = await renderDone({ captions: { enabled: false } });
    const out = await h.call('export_subtitles', { jobId: done.structured['jobId'] });
    expect(out.isError).toBe(false);
    expect(await readFile(files(out)[0]?.path ?? '', 'utf8')).toContain('Nobody');
  });

  it('S8: no spoken words gives SUBTITLES_EMPTY and writes no file', async () => {
    const maker = createFakeSubtitleMaker(() => ({
      ok: false,
      error: { code: 'SUBTITLES_EMPTY', message: 'No words.', hint: 'Keep some speech.' },
    }));
    h = await startHarness({ overrides: { subtitleMaker: maker } });
    const done = await renderDone();
    const out = await h.call('export_subtitles', { jobId: done.structured['jobId'] });
    expect(out.isError).toBe(true);
    expect(out.text).toContain('SUBTITLES_EMPTY');
    expect(out.text).toContain('hint: Keep some speech.');
    expect((await readdir(h.home)).filter((name) => /\.(srt|vtt)$/.test(name))).toEqual([]);
  });

  it('S8: a plan that cuts every word gives SUBTITLES_EMPTY from the real maker, no file', async () => {
    h = await startHarness({ overrides: real });
    // Cut each word's own range: 1 s or more of silence stays, so plan_edit accepts the plan.
    // No featured words: a featured word inside a cut is FEATURED_WORD_CUT.
    const cutAll = exampleAnalysis().transcript.words.map((word) => ({
      id: `cut-${String(word.i)}`,
      range: word.range,
      reason: 'manual',
    }));
    const done = await renderDone({ cuts: cutAll, style: { id: 'billboard', slots: {} } });
    const out = await h.call('export_subtitles', { jobId: done.structured['jobId'] });
    expect(out.isError).toBe(true);
    expect(out.text).toContain('SUBTITLES_EMPTY');
    expect((await readdir(h.home)).filter((name) => /\.(srt|vtt)$/.test(name))).toEqual([]);
  });

  it('S17: a multi-canvas job gets one file, named after the first output', async () => {
    h = await startHarness({ overrides: real });
    const done = await renderDone({ canvases: ['9:16', '16:9'] });
    const first = String(done.structured['outputPath']);
    const out = await h.call('export_subtitles', { jobId: done.structured['jobId'] });
    expect(files(out)).toHaveLength(1);
    expect(files(out)[0]?.path).toBe(first.replace(/\.mp4$/, '.srt'));
    expect((await readdir(h.home)).filter((name) => name.endsWith('.srt'))).toHaveLength(1);
  });

  it('S19: unknown, failed or non-render jobs are clear errors', async () => {
    h = await startHarness({ overrides: real });
    const unknown = await h.call('export_subtitles', { jobId: 'rj-nope' });
    expect(unknown.isError).toBe(true);
    expect(unknown.text).toContain('JOB_NOT_FOUND');
    expect(unknown.text).toContain('hint:');

    const clipPath = await h.clip('speech.mov');
    await h.call('analyze', { clipPath });
    const jobFiles = await readdir(join(h.home, '.work', 'jobs'));
    const analyzeJob = jobFiles.find((name) => name.startsWith('aj-'))?.replace('.json', '');
    expect(analyzeJob).toBeDefined();
    const notRender = await h.call('export_subtitles', { jobId: analyzeJob });
    expect(notRender.text).toContain('JOB_NOT_RENDER');
  });

  it('S19: a render still running, or cancelled, is JOB_NOT_FINISHED', async () => {
    h = await startHarness({
      waitMs: 50,
      overrides: { ...real, renderer: createFakeReelRenderer({ clock, stepMs: 50, steps: 20 }) },
    });
    const { planId } = await analyzedAndPlanned(h);
    const started = await h.call('render', { planId });
    const jobId = started.structured['jobId'];
    const running = await h.call('export_subtitles', { jobId });
    expect(running.isError).toBe(true);
    expect(running.text).toContain('JOB_NOT_FINISHED');
    expect(running.text).toContain('has not finished yet (running)');
    expect(running.text).toContain('hint:');
    const stopped = await h.call('job_status', { jobId, cancel: true });
    expect(stopped.structured['state']).toBe('cancelled');
    const cancelled = await h.call('export_subtitles', { jobId });
    expect(cancelled.text).toContain('JOB_NOT_FINISHED');
    expect(cancelled.text).toContain('did not finish (cancelled)');
  });

  it('S19: a failed render says to render again, not to wait', async () => {
    const failing = {
      render: () =>
        Promise.resolve(err(engineError('RENDER_BROKE', 'The encoder crashed.', 'Try again.'))),
    };
    h = await startHarness({ overrides: { ...real, renderer: failing } });
    const { planId } = await analyzedAndPlanned(h);
    const started = await h.call('render', { planId });
    const failed = await untilDone(h, started.structured['jobId']);
    expect(failed.structured['state']).toBe('failed');
    const out = await h.call('export_subtitles', { jobId: started.structured['jobId'] });
    expect(out.isError).toBe(true);
    expect(out.text).toContain('JOB_NOT_FINISHED');
    expect(out.text).toContain('did not finish (failed)');
    expect(out.text).toContain('Render the plan again');
    expect(out.text).not.toContain('job_status');
  });

  it('S20: calling twice overwrites the same file with the same bytes', async () => {
    h = await startHarness({ overrides: real });
    const done = await renderDone();
    const args = { jobId: done.structured['jobId'], formats: ['srt', 'vtt'] };
    const first = await h.call('export_subtitles', args);
    const before = await Promise.all(files(first).map((file) => readFile(file.path)));
    const second = await h.call('export_subtitles', args);
    expect(files(second)).toEqual(files(first));
    const after = await Promise.all(files(second).map((file) => readFile(file.path)));
    expect(after).toEqual(before);
    expect((await readdir(h.home)).filter((name) => name.includes('.part'))).toEqual([]);
  });

  it('S21: a story-mode reel works, with times from the story analysis', async () => {
    h = await startHarness({ overrides: real });
    const told = await h.call('story', { script: 'Sleep is a superpower. Protect it.' });
    const planned = await h.call('plan_edit', { plan: told.structured['starterPlan'] });
    const started = await h.call('render', { planId: planned.structured['planId'] });
    const done = await untilDone(h, started.structured['jobId']);
    const out = await h.call('export_subtitles', { jobId: done.structured['jobId'] });
    expect(out.isError).toBe(false);
    const path = files(out)[0]?.path ?? '';
    expect(existsSync(path)).toBe(true);
    expect(basename(path)).toBe(
      basename(String(done.structured['outputPath'])).replace('.mp4', '.srt'),
    );
    expect(join(h.home, basename(path))).toBe(path);
    expect(await readFile(path, 'utf8')).toContain('superpower');
  });

  it('says so when the engine has no subtitle maker', async () => {
    h = await startHarness();
    const maker = h.container.services.subtitleMaker;
    expect(maker).toBeDefined();
    const bare = { ...h.container.services };
    delete (bare as { subtitleMaker?: unknown }).subtitleMaker;
    const { exportSubtitles } = await import('../../src/application/export-subtitles.js');
    const result = await exportSubtitles(bare, { jobId: 'rj-x', formats: ['srt'] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('SUBTITLES_UNAVAILABLE');
  });
});

describe('render result next line', () => {
  it('mentions export_subtitles with the jobId', async () => {
    h = await startHarness();
    const done = await renderDone();
    expect(done.text).toContain('call export_subtitles with this jobId');
    const lines = done.text.trim().split('\n');
    expect(lines.at(-1)).toMatch(/^next:/);
    expect(lines.findIndex((l) => l.startsWith('optional:'))).toBeLessThan(
      lines.findIndex((l) => l.startsWith('next:')),
    );
  });
});
