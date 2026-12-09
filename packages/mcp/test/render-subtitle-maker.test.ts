import { engineError, err, type EngineError } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createFakeSubtitleMaker } from '../src/adapters/fakes/fake-subtitle-maker.adapter.js';
import { createRenderSubtitleMaker } from '../src/adapters/real/render-subtitle-maker.adapter.js';
import type { SubtitleRequest } from '../src/ports/subtitle-maker.port.js';
import { billboardExample } from '../../render/test/fixtures/billboard-example.js';

const { plan, analysis, timeline } = billboardExample();
const base = {
  plan,
  analysis,
  frameRate: { num: 30000, den: 1001 },
  durationMs: timeline.durationMs,
};
const request = (formats: SubtitleRequest['formats']): SubtitleRequest => ({ ...base, formats });

describe('createRenderSubtitleMaker', () => {
  const maker = createRenderSubtitleMaker();

  it('makes one file per format, in the asked order', () => {
    const made = maker.make(request(['vtt', 'srt']));
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    const { files, warnings } = made.value;
    expect(files.map((file) => file.format)).toEqual(['vtt', 'srt']);
    expect(files.map((file) => file.lang)).toEqual([undefined, undefined]);
    expect(files[0]?.text.startsWith('WEBVTT')).toBe(true);
    expect(files[1]?.text).toMatch(/^1\r?\n\d\d:\d\d:\d\d,\d{3} --> /);
    expect(files[1]?.text).toContain('Nobody');
    expect(warnings).toEqual([]);
  });

  const translation = {
    lang: 'es',
    show: false,
    segments: [
      { startWord: 0, endWord: 7, text: 'Nadie te cuenta esto sobre llevar una tienda.' },
      { startWord: 9, endWord: 19, text: 'x'.repeat(90) },
    ],
  };
  const bilingual = { ...plan, captions: { ...plan.captions, translation } };

  it('with translation, adds one translation file per format after the spoken ones', () => {
    const made = maker.make({ ...request(['srt', 'vtt']), plan: bilingual, translation: true });
    if (!made.ok) throw new Error(made.error.code);
    const { files, warnings } = made.value;
    expect(files.map((file) => [file.format, file.lang])).toEqual([
      ['srt', undefined],
      ['vtt', undefined],
      ['srt', 'es'],
      ['vtt', 'es'],
    ]);
    expect(files[2]?.text).toContain('Nadie te cuenta');
    expect(files[3]?.text.startsWith('WEBVTT')).toBe(true);
    expect(warnings.map((w) => w.code)).toEqual(['SUBTITLE_CUE_LONG']);
  });

  it('without translation: true writes only the spoken file, even when the plan has one', () => {
    const made = maker.make({ ...request(['srt']), plan: bilingual });
    expect(made.ok && made.value.files.map((file) => file.lang)).toEqual([undefined]);
    expect(made.ok && made.value.warnings).toEqual([]);
  });

  it('says SUBTITLES_NO_TRANSLATION for translation: true on a plan without one', () => {
    const made = maker.make({ ...request(['srt']), translation: true });
    expect(made.ok).toBe(false);
    if (!made.ok) expect(made.error.code).toBe('SUBTITLES_NO_TRANSLATION');
  });

  it('passes the facade error through', () => {
    const cutAll = {
      ...plan,
      cuts: [{ id: 'c', range: { startMs: 0, endMs: 20_000 }, reason: 'manual' as const }],
    };
    const made = maker.make({ ...request(['srt']), plan: cutAll });
    expect(made.ok).toBe(false);
    if (!made.ok) expect(made.error.code).toBe('SUBTITLES_EMPTY');
  });
});

describe('createFakeSubtitleMaker', () => {
  it('returns a placeholder per format and records calls', () => {
    const fake = createFakeSubtitleMaker();
    const made = fake.make(request(['srt', 'vtt']));
    expect(made.ok && made.value.files.map((f) => f.format)).toEqual(['srt', 'vtt']);
    expect(fake.calls).toHaveLength(1);
  });

  it('mirrors translation: a placeholder per format in the plan language, or NO_TRANSLATION', () => {
    const fake = createFakeSubtitleMaker();
    const translation = { lang: 'en', segments: [{ startWord: 0, endWord: 1, text: 'hi' }] };
    const bilingual = { ...plan, captions: { ...plan.captions, translation } };
    const made = fake.make({ ...request(['srt']), plan: bilingual, translation: true });
    expect(made.ok && made.value.files.map((f) => f.lang)).toEqual([undefined, 'en']);
    const missing = fake.make({ ...request(['srt']), translation: true });
    expect(!missing.ok && missing.error.code).toBe('SUBTITLES_NO_TRANSLATION');
  });

  it('returns the supplied outcome', () => {
    const failure: EngineError = engineError('SUBTITLES_EMPTY', 'none');
    const fake = createFakeSubtitleMaker(() => err(failure));
    expect(fake.make(request(['srt']))).toEqual(err(failure));
  });
});
