import { describe, expect, it } from 'vitest';
import { filter } from './filter-graph.js';
import { AFFTDN_LATENCY_SAMPLES, enhanceFilters, makeupGainDb } from './voice-chain.js';

describe('enhanceFilters', () => {
  it('builds the standard voice chain: rumble cut, denoise, presence, gentle compression, de-ess', () => {
    expect(enhanceFilters('standard').map((f) => f.name)).toEqual([
      'highpass',
      'apad',
      'afftdn',
      'atrim',
      'asetpts',
      'equalizer',
      'acompressor',
      'deesser',
    ]);
  });

  it('undoes afftdn latency so words keep their attack and stay in sync with the lips', () => {
    const filters = enhanceFilters('light');
    expect(filters).toContainEqual(filter('apad', { pad_len: AFFTDN_LATENCY_SAMPLES }));
    expect(filters).toContainEqual(filter('atrim', { start_sample: AFFTDN_LATENCY_SAMPLES }));
    expect(filters).toContainEqual(filter('asetpts', ['N/SR/TB']));
    expect(AFFTDN_LATENCY_SAMPLES).toBe(1200);
  });

  it('grows denoise, presence and compression with strength, never past gentle limits', () => {
    const arg = (strength: 'light' | 'standard' | 'strong', name: string, key: string) => {
      const found = enhanceFilters(strength).find((f) => f.name === name);
      return (found?.args as Record<string, number> | undefined)?.[key];
    };
    expect(arg('light', 'afftdn', 'nr')).toBeLessThan(arg('standard', 'afftdn', 'nr') ?? 0);
    expect(arg('standard', 'afftdn', 'nr')).toBeLessThan(arg('strong', 'afftdn', 'nr') ?? 0);
    expect(arg('strong', 'afftdn', 'nr')).toBeLessThanOrEqual(18);
    expect(arg('light', 'equalizer', 'g')).toBeLessThan(arg('strong', 'equalizer', 'g') ?? 0);
    expect(arg('strong', 'equalizer', 'g')).toBeLessThanOrEqual(3);
    expect(arg('strong', 'acompressor', 'ratio')).toBeLessThanOrEqual(2.5);
    expect(arg('light', 'deesser', 'i')).toBeLessThan(arg('strong', 'deesser', 'i') ?? 0);
    expect(arg('standard', 'acompressor', 'attack')).toBeGreaterThanOrEqual(15);
    expect(arg('standard', 'acompressor', 'release')).toBeGreaterThanOrEqual(200);
  });

  it('tracks the noise floor instead of assuming one', () => {
    expect(enhanceFilters('standard')).toContainEqual(filter('afftdn', { nr: 12, nf: -50, tn: 1 }));
  });
});

describe('makeupGainDb', () => {
  it('gives back what the clean-up took, to 0.1 dB', () => {
    expect(makeupGainDb({ dry: -14.8, wet: -19.53 })).toBe(4.7);
    expect(makeupGainDb({ dry: -20, wet: -19 })).toBe(-1);
  });

  it('never boosts silence and stays within 12 dB', () => {
    expect(makeupGainDb({ dry: -Infinity, wet: -Infinity })).toBe(0);
    expect(makeupGainDb({ dry: -75, wet: -80 })).toBe(0);
    expect(makeupGainDb({ dry: -10, wet: -40 })).toBe(12);
  });
});
