import { describe, expect, it } from 'vitest';
import { DEFAULT_WAIT_MS, MAX_WAIT_MS, readConfig } from './config.js';

describe('readConfig', () => {
  it('uses defaults when nothing is set', () => {
    const config = readConfig({}, '/Users/me');
    expect(config).toEqual({
      home: '/Users/me/Movies/Reelsmith',
      waitMs: DEFAULT_WAIT_MS,
      fake: false,
      fakeStepMs: 100,
      warnings: [],
    });
  });

  it('reads REELSMITH_HOME with ~ and quotes', () => {
    expect(readConfig({ REELSMITH_HOME: '"~/Reels"' }, '/Users/me').home).toBe('/Users/me/Reels');
  });

  it('falls back with a warning for a relative REELSMITH_HOME', () => {
    const config = readConfig({ REELSMITH_HOME: 'reels' }, '/Users/me');
    expect(config.home).toBe('/Users/me/Movies/Reelsmith');
    expect(config.warnings[0]).toContain('REELSMITH_HOME');
  });

  it('reads, validates and caps REELSMITH_WAIT_MS', () => {
    expect(readConfig({ REELSMITH_WAIT_MS: '250' }, '/h').waitMs).toBe(250);
    expect(readConfig({ REELSMITH_WAIT_MS: '0' }, '/h').waitMs).toBe(0);
    const bad = readConfig({ REELSMITH_WAIT_MS: 'soon' }, '/h');
    expect(bad.waitMs).toBe(DEFAULT_WAIT_MS);
    expect(bad.warnings).toHaveLength(1);
    expect(readConfig({ REELSMITH_WAIT_MS: '900000' }, '/h').waitMs).toBe(MAX_WAIT_MS);
  });

  it('reads REELSMITH_FAKE_STEP_MS for slow fake renders', () => {
    expect(readConfig({ REELSMITH_FAKE_STEP_MS: '1500' }, '/h').fakeStepMs).toBe(1500);
    expect(readConfig({ REELSMITH_FAKE_STEP_MS: '-1' }, '/h').fakeStepMs).toBe(100);
  });

  it('reads REELSMITH_FAKE', () => {
    expect(readConfig({ REELSMITH_FAKE: '1' }, '/h').fake).toBe(true);
    expect(readConfig({ REELSMITH_FAKE: '0' }, '/h').fake).toBe(false);
  });
});
