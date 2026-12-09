import type { EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { billboardExample } from '../../test/fixtures/billboard-example.js';
import { subtitlesFor, translationSubtitlesFor } from './subtitles-for.js';

const { plan, analysis, timeline } = billboardExample();
const frameRate = { num: 30000, den: 1001 };

function cuesFor(changed: EditPlan) {
  const made = subtitlesFor({
    plan: changed,
    analysis,
    frameRate,
    durationMs: timeline.durationMs,
  });
  if (!made.ok) throw new Error(made.error.code);
  return made.value;
}

const textOf = (changed: EditPlan): string =>
  cuesFor(changed)
    .map((cue) => cue.lines.join(' '))
    .join(' ');

const withCaptions = (captions: Partial<EditPlan['captions']>): EditPlan => ({
  ...plan,
  captions: { ...plan.captions, ...captions },
});

describe('subtitlesFor on docs/examples/billboard', () => {
  it('puts cues in output time and drops words that were cut', () => {
    const cues = cuesFor(plan);
    const text = textOf(plan);
    expect(text).toContain('Nobody tells you this');
    expect(text).not.toContain('Um');
    expect(cues[0]?.startMs).toBeGreaterThanOrEqual(400);
    const last = cues[cues.length - 1];
    expect(last?.endMs).toBeLessThanOrEqual(timeline.durationMs);
    // the 1.5 s pause cut: the last word is spoken at 8450 in the source, earlier in the output
    expect(last?.endMs).toBeLessThan(8700);
  });

  it('shows caption overrides', () => {
    expect(textOf(plan)).toContain('100');
    expect(textOf(plan)).not.toContain('hundred');
  });

  it('shows a replaced phrase once, not once per joined word', () => {
    const text = textOf(withCaptions({ replace: [{ from: 'a store', to: 'Wiki Club' }] }));
    expect(text.match(/Wiki Club/g)).toHaveLength(1);
    expect(text).not.toContain('store');
  });

  it('never upper-cases, even when the plan asks for upper case', () => {
    const upper = withCaptions({ preset: 'bold-caps', tweaks: { uppercase: true } });
    expect(textOf(upper)).toBe(textOf(plan));
    expect(textOf(upper)).toContain('Nobody');
  });

  it('builds cues when captions are off', () => {
    const off = withCaptions({ enabled: false });
    expect(cuesFor(off)).toEqual(cuesFor(plan));
  });

  it('says SUBTITLES_EMPTY when every word is cut', () => {
    const cutAll: EditPlan = {
      ...plan,
      cuts: [{ id: 'cut-all', range: { startMs: 0, endMs: 20_000 }, reason: 'manual' }],
    };
    const made = subtitlesFor({ plan: cutAll, analysis, frameRate, durationMs: 1000 });
    expect(made.ok).toBe(false);
    if (!made.ok) {
      expect(made.error.code).toBe('SUBTITLES_EMPTY');
      expect(made.error.hint).toBeTruthy();
    }
  });
});

const translation = {
  lang: 'es',
  show: false,
  segments: [
    { startWord: 0, endWord: 7, text: 'Nadie te cuenta esto sobre llevar una tienda.' },
    { startWord: 9, endWord: 12, text: 'Tus primeros 100 pedidos' },
    { startWord: 13, endWord: 19, text: 'vienen de gente que ya te conoce.' },
  ],
};
const bilingual = withCaptions({ translation });

describe('translationSubtitlesFor on docs/examples/billboard', () => {
  it('makes one cue per segment with the plan language, lined up with the spoken cues', () => {
    const made = translationSubtitlesFor({
      plan: bilingual,
      analysis,
      frameRate,
      durationMs: timeline.durationMs,
    });
    if (!made.ok) throw new Error(made.error.code);
    expect(made.value.lang).toBe('es');
    expect(made.value.cues.map((c) => c.lines.join(' '))).toEqual(
      translation.segments.map((s) => s.text),
    );
    expect(made.value.warnings).toEqual([]);
    const spokenStarts = new Set(cuesFor(bilingual).map((c) => c.startMs));
    for (const cue of made.value.cues) expect(spokenStarts.has(cue.startMs)).toBe(true);
  });

  it('breaks the spoken cues at segment boundaries, whatever show is', () => {
    const shown = withCaptions({ translation: { ...translation, show: true } });
    const texts = cuesFor(bilingual).map((c) => c.lines.join(' '));
    expect(texts).toContain('your first 100 orders');
    expect(cuesFor(shown)).toEqual(cuesFor(bilingual));
  });

  it('says SUBTITLES_NO_TRANSLATION when the plan has no translation', () => {
    const made = translationSubtitlesFor({ plan, analysis, frameRate, durationMs: 1000 });
    expect(made.ok).toBe(false);
    if (!made.ok) {
      expect(made.error.code).toBe('SUBTITLES_NO_TRANSLATION');
      expect(made.error.hint).toContain('revise');
    }
  });

  it('says SUBTITLES_EMPTY when every translated word is cut', () => {
    const cutAll: EditPlan = {
      ...bilingual,
      cuts: [{ id: 'cut-all', range: { startMs: 0, endMs: 20_000 }, reason: 'manual' }],
    };
    const made = translationSubtitlesFor({ plan: cutAll, analysis, frameRate, durationMs: 1000 });
    expect(made.ok).toBe(false);
    if (!made.ok) expect(made.error.code).toBe('SUBTITLES_EMPTY');
  });
});
