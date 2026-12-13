import type { EditPlan } from '@reelsmith/schema';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './api.js';
import { renderArgs, renderOutcome, startRender } from './render-actions.js';
import { createStore, initialState } from './store.js';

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

describe('startRender remembers what kind of render it tried', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const failingRender = () =>
    vi.spyOn(api, 'render').mockRejectedValue(new Error('CanvasKit could not make a surface'));

  it('a failed Render again keeps attemptForce, so Try again forces too', async () => {
    const render = failingRender();
    const store = createStore({ ...initialState, plan: {} as EditPlan, planId: 'p1' });
    await startRender(store, { again: true });
    expect(render).toHaveBeenCalledWith('p1', true, {});
    expect(store.get().render).toMatchObject({
      status: 'failed',
      attemptPlanId: 'p1',
      attemptForce: true,
    });
  });

  it('a failed plain render does not force', async () => {
    failingRender();
    const store = createStore({ ...initialState, plan: {} as EditPlan, planId: 'p1' });
    await startRender(store);
    expect(store.get().render.attemptForce).toBe(false);
  });
});
