import { describe, expect, it } from 'vitest';
import { initialTheme, otherTheme } from './theme.js';

describe('initialTheme', () => {
  it('keeps a saved choice over the system', () => {
    expect(initialTheme('dark', true)).toBe('dark');
    expect(initialTheme('light', false)).toBe('light');
  });

  it('follows the system when nothing valid is saved', () => {
    expect(initialTheme(null, true)).toBe('light');
    expect(initialTheme('blue', false)).toBe('dark');
  });
});

describe('otherTheme', () => {
  it('flips between the two', () => {
    expect(otherTheme('light')).toBe('dark');
    expect(otherTheme('dark')).toBe('light');
  });
});
