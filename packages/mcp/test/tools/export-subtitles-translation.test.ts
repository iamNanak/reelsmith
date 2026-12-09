import { readFile, readdir } from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { createRenderSubtitleMaker } from '../../src/adapters/real/render-subtitle-maker.adapter.js';
import { examplePlanJson } from '../fixtures.js';
import { analyzedAndPlanned, startHarness, untilDone, type Harness } from '../harness.js';

let h: Harness;

afterEach(async () => {
  await h.close();
});

const real = { subtitleMaker: createRenderSubtitleMaker() };

const SEGMENTS = [
  { startWord: 0, endWord: 7, text: 'Nadie te cuenta esto sobre llevar una tienda.' },
  { startWord: 9, endWord: 12, text: 'Tus primeros 100 pedidos' },
  { startWord: 13, endWord: 19, text: 'vienen de gente que ya te conoce.' },
];

function withTranslation(segments = SEGMENTS, lang = 'es') {
  const captions = examplePlanJson()['captions'] as Record<string, unknown>;
  return { captions: { ...captions, translation: { lang, show: false, segments } } };
}

async function renderDone(over: Record<string, unknown> = {}) {
  const { planId } = await analyzedAndPlanned(h, over);
  const started = await h.call('render', { planId });
  return untilDone(h, started.structured['jobId']);
}

function files(outcome: { structured: Record<string, unknown> }) {
  return outcome.structured['subtitles'] as { format: string; path: string; lang?: string }[];
}

const subtitleNames = async () =>
  (await readdir(h.home)).filter((name) => /\.(srt|vtt)$/.test(name)).sort();

describe('export_subtitles with translation: true', () => {
  it('writes take.srt and take.<lang>.srt (and the vtt pair) beside the reel', async () => {
    h = await startHarness({ overrides: real });
    const done = await renderDone(withTranslation(SEGMENTS, 'pt-BR'));
    const stem = String(done.structured['outputPath']).replace(/\.mp4$/, '');
    const out = await h.call('export_subtitles', {
      jobId: done.structured['jobId'],
      formats: ['srt', 'vtt'],
      translation: true,
    });
    expect(out.isError).toBe(false);
    expect(files(out)).toEqual([
      { format: 'srt', path: `${stem}.srt` },
      { format: 'vtt', path: `${stem}.vtt` },
      { format: 'srt', path: `${stem}.pt-BR.srt`, lang: 'pt-BR' },
      { format: 'vtt', path: `${stem}.pt-BR.vtt`, lang: 'pt-BR' },
    ]);
    expect(out.text).toContain(`subtitles: ${stem}.pt-BR.srt (translation, pt-BR)`);
    expect(out.text).not.toContain('warnings');
    expect(out.structured['warnings']).toBeUndefined();
    const translated = await readFile(`${stem}.pt-BR.srt`, 'utf8');
    expect(translated).toContain('Tus primeros 100 pedidos');
    expect(translated.match(/ --> /g)).toHaveLength(3);
    expect(await readFile(`${stem}.srt`, 'utf8')).toContain('Nobody');
    expect(await subtitleNames()).toHaveLength(4);
  });

  it('without translation: true writes only the spoken file, broken at the segments', async () => {
    h = await startHarness({ overrides: real });
    const done = await renderDone(withTranslation());
    const out = await h.call('export_subtitles', { jobId: done.structured['jobId'] });
    expect(files(out)).toHaveLength(1);
    expect(await readFile(files(out)[0]?.path ?? '', 'utf8')).toContain(
      '\r\nyour first 100 orders\r\n',
    );
  });

  it('says SUBTITLES_NO_TRANSLATION when the plan has none, and writes nothing', async () => {
    h = await startHarness({ overrides: real });
    const done = await renderDone();
    const out = await h.call('export_subtitles', {
      jobId: done.structured['jobId'],
      translation: true,
    });
    expect(out.isError).toBe(true);
    expect(out.text).toContain('SUBTITLES_NO_TRANSLATION');
    expect(out.text).toContain('hint:');
    expect(await subtitleNames()).toEqual([]);
  });

  it('lists SUBTITLE_CUE_LONG warnings in the reply and the structured content', async () => {
    h = await startHarness({ overrides: real });
    const long = [SEGMENTS[0], { startWord: 9, endWord: 19, text: 'x'.repeat(90) }];
    const done = await renderDone(withTranslation(long as typeof SEGMENTS, 'en'));
    const out = await h.call('export_subtitles', {
      jobId: done.structured['jobId'],
      translation: true,
    });
    expect(out.isError).toBe(false);
    expect(files(out).map((file) => file.lang)).toEqual([undefined, 'en']);
    expect(out.text).toContain('WARNING SUBTITLE_CUE_LONG at captions.translation.segments[1]');
    expect(out.text).toContain('hint: Shorten');
    const warnings = out.structured['warnings'] as { code: string }[];
    expect(warnings.map((w) => w.code)).toEqual(['SUBTITLE_CUE_LONG']);
  });
});
