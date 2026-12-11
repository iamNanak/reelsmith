import { describe, expect, it } from 'vitest';
import { starterStyleId } from './plan-model.js';

describe('starterStyleId', () => {
  it('opens a clip in mural even when another installed style sorts first', () => {
    expect(starterStyleId([{ id: 'golden' }, { id: 'mural' }])).toBe('mural');
  });

  it('falls back to the first listed style, then to mural', () => {
    expect(starterStyleId([{ id: 'noir' }])).toBe('noir');
    expect(starterStyleId([])).toBe('mural');
  });
});
