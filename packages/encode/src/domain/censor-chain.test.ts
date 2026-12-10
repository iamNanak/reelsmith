import { describe, expect, it } from 'vitest';
import { censorFilter, censorOutputSpans } from './censor-chain.js';
import type { FrameSpanPlan } from './frame-spans.js';

// Two kept spans: source 0–1 s → output 0–1 s, source 2–3 s → output 1–2 s.
const plan: FrameSpanPlan = {
  spans: [
    { startFrame: 0, endFrame: 30, outputStartFrame: 0, sourceStartSample: 0, sampleCount: 48_000 },
    {
      startFrame: 60,
      endFrame: 90,
      outputStartFrame: 30,
      sourceStartSample: 96_000,
      sampleCount: 48_000,
    },
  ],
  frameCount: 60,
  sampleCount: 96_000,
};

describe('censorOutputSpans', () => {
  it('moves source word times onto the output, padded on both sides', () => {
    expect(censorOutputSpans(plan, [{ startMs: 2_400, endMs: 2_600 }], { padMs: 20 })).toEqual([
      { startS: 1.38, endS: 1.62 },
    ]);
  });

  it('drops words that were cut and clips words that straddle a cut', () => {
    expect(
      censorOutputSpans(
        plan,
        [
          { startMs: 1_200, endMs: 1_500 },
          { startMs: 900, endMs: 1_100 },
        ],
        { padMs: 0 },
      ),
    ).toEqual([{ startS: 0.9, endS: 1 }]);
  });

  it('merges spans that touch, so two bleeps in a row make one', () => {
    expect(
      censorOutputSpans(
        plan,
        [
          { startMs: 100, endMs: 300 },
          { startMs: 320, endMs: 500 },
        ],
        { padMs: 20 },
      ),
    ).toEqual([{ startS: 0.08, endS: 0.52 }]);
  });
});

describe('censorFilter', () => {
  const spans = [{ startS: 1, endS: 1.5 }];

  it('mutes with a short ramp at each edge so the cut does not click', () => {
    const f = censorFilter({ mode: 'mute', spans });
    expect(f.name).toBe('aeval');
    expect(f.args).toEqual({
      exprs: 'val(ch)*clip((abs(t-1.25)-0.25)/0.005,0,1)',
      c: 'same',
    });
  });

  it('bleeps: a 1 kHz tone fills exactly the muted part', () => {
    const f = censorFilter({ mode: 'bleep', spans });
    const g = 'clip((abs(t-1.25)-0.25)/0.005,0,1)';
    expect(f.args).toEqual({
      exprs: `val(ch)*${g}+0.1*sin(2*PI*1000*t)*(1-${g})`,
      c: 'same',
    });
  });

  it('multiplies the gates of several spans', () => {
    const f = censorFilter({
      mode: 'mute',
      spans: [
        { startS: 1, endS: 1.5 },
        { startS: 3, endS: 3.2 },
      ],
    });
    expect((f.args as Record<string, string>)['exprs']).toBe(
      'val(ch)*(clip((abs(t-1.25)-0.25)/0.005,0,1)*clip((abs(t-3.1)-0.1)/0.005,0,1))',
    );
  });
});
