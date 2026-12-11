import { describe, expect, it } from 'vitest';
import { renderArgs, renderOutcome } from './render-actions.js';

describe('renderOutcome', () => {
  it('a finished answer without force is a reused reel', () => {
    expect(renderOutcome({ state: 'succeeded' }, false)).toBe('reused');
  });
  it('a finished answer with force is a new reel', () => {
    expect(renderOutcome({ state: 'succeeded' }, true)).toBe('done');
  });
  it('queued or running answers are followed', () => {
    expect(renderOutcome({ state: 'running' }, false)).toBe('follow');
    expect(renderOutcome({ state: 'queued' }, true)).toBe('follow');
  });
});

describe('renderArgs', () => {
  it('options never force; only again does', () => {
    const state = { renderOptions: { emojis: 'auto' as const } };
    expect(renderArgs(state, false)).toEqual({ options: { emojis: 'auto' }, force: false });
    expect(renderArgs(state, true).force).toBe(true);
  });
});
