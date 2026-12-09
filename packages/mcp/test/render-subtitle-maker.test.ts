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
    expect(made.value.map((file) => file.format)).toEqual(['vtt', 'srt']);
    expect(made.value[0]?.text.startsWith('WEBVTT')).toBe(true);
    expect(made.value[1]?.text).toMatch(/^1\r?\n\d\d:\d\d:\d\d,\d{3} --> /);
    expect(made.value[1]?.text).toContain('Nobody');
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
    expect(made.ok && made.value.map((f) => f.format)).toEqual(['srt', 'vtt']);
    expect(fake.calls).toHaveLength(1);
  });

  it('returns the supplied outcome', () => {
    const failure: EngineError = engineError('SUBTITLES_EMPTY', 'none');
    const fake = createFakeSubtitleMaker(() => err(failure));
    expect(fake.make(request(['srt']))).toEqual(err(failure));
  });
});
