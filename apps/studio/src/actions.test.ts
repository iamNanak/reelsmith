import type { Analysis, EditPlan } from '@reelsmith/schema';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openClip, step } from './actions.js';
import { loadLastClip, openedPhase, rememberOpenClip, resumeLastClip } from './last-clip.js';
import { api, type PlanAnswer } from './api.js';
import { createStore, initialState, type Store } from './store.js';

// The plan checks need a real plan and analysis; these tests only follow planIds.
vi.mock('./plan-model.js', async (importActual) => ({
  ...(await importActual<Record<string, unknown>>()),
  localIssues: () => [],
}));

afterEach(() => {
  vi.restoreAllMocks();
});

const PLANS = ['p0', 'p1', 'p2', 'p3', 'p4'];

/** A bridge with a saved history p0…p4 that answers undo/redo late, the later calls sooner. */
function fakeHistory(): { current: () => string } {
  let cursor = PLANS.length - 1;
  let delay = 40;
  const answer = (planId: string, move: -1 | 1): Promise<PlanAnswer> => {
    delay = Math.max(1, delay - 5);
    return new Promise((resolve) => {
      setTimeout(() => {
        if (planId !== PLANS[cursor]) {
          resolve({ ok: false, text: 'PLAN_NOT_CURRENT', issues: [] });
          return;
        }
        cursor += move;
        resolve(planAnswer(cursor));
      }, delay);
    });
  };
  vi.spyOn(api, 'undo').mockImplementation((_a, planId) => answer(planId, -1));
  vi.spyOn(api, 'redo').mockImplementation((_a, planId) => answer(planId, 1));
  return { current: () => PLANS[cursor] ?? '' };
}

function lines(cursor: number): string[] {
  return PLANS.map((id, i) => `  ${String(i)}. edit (${id})${i === cursor ? '  ← current' : ''}`);
}

function planAnswer(cursor: number): PlanAnswer {
  const planId = PLANS[cursor] ?? '';
  return { ok: true, planId, plan: {} as EditPlan, history: lines(cursor), warnings: [] };
}

function openStore(): Store {
  const last = PLANS.length - 1;
  return createStore({
    ...initialState,
    analysis: { id: 'a1' } as Analysis,
    plan: {} as EditPlan,
    planId: PLANS[last],
    history: { canUndo: true, canRedo: false, lines: lines(last) },
  });
}

describe('step (undo/redo)', () => {
  it('fast presses run in order, each from the plan the one before it left (B1)', async () => {
    const server = fakeHistory();
    const store = openStore();
    const presses = [
      ...Array.from({ length: 4 }, () => step(store, 'undo')),
      ...Array.from({ length: 4 }, () => step(store, 'redo')),
    ];
    await Promise.all(presses);
    expect(server.current()).toBe('p4');
    expect(store.get().planId).toBe('p4');
    expect(store.get().history.canRedo).toBe(false);
    expect(store.get().busy).toBeUndefined();
  });

  it('clears busy and shows the error when the call throws (B1)', async () => {
    vi.spyOn(api, 'undo').mockRejectedValue(new Error('bridge down'));
    const store = openStore();
    await step(store, 'undo').catch(() => undefined);
    expect(store.get().busy).toBeUndefined();
    expect(store.get().toast).toEqual({ text: 'bridge down', kind: 'error' });
  });
});

/** An analysis of the given length; only the fields openClip and starterPlan read. */
function analysisOf(durationMs: number): Analysis {
  return {
    id: 'a-long',
    media: { path: '/v/talk.mp4', durationMs },
    transcript: { words: [] },
    suggestedCuts: [],
  } as unknown as Analysis;
}

/** A bridge where the clip is already analysed; `saved` gives it a saved plan history. */
function fakeOpen(durationMs: number, saved = false) {
  vi.spyOn(api, 'analysis').mockResolvedValue({ analysis: analysisOf(durationMs) });
  vi.spyOn(api, 'assets').mockResolvedValue({
    ok: true,
    styles: [{ id: 'mural' }],
  } as unknown as Awaited<ReturnType<typeof api.assets>>);
  vi.spyOn(api, 'history').mockResolvedValue(
    saved
      ? { entries: [{ planId: 'p9', description: 'Trimmed' }], cursor: 0 }
      : { entries: [], cursor: -1 },
  );
  vi.spyOn(api, 'plan').mockResolvedValue(planAnswer(0));
  // The engine refuses a whole-video plan longer than 180 s (analyze's MAX_CLIP_MS).
  const planEdit = vi
    .spyOn(api, 'planEdit')
    .mockImplementation(() =>
      Promise.resolve(
        durationMs > 180_000
          ? { ok: false, text: 'SOURCE_TOO_LONG: a reel takes at most 3 min', issues: [] }
          : planAnswer(0),
      ),
    );
  return { planEdit };
}

const opened = () => Promise.resolve({ ok: true, analysisId: 'a-long' });

describe('openClip (long sources)', () => {
  it('a source longer than 180 s with no saved history goes to picking, not planEdit', async () => {
    const { planEdit } = fakeOpen(42 * 60_000);
    const store = createStore();
    await openClip(store, opened);
    expect(planEdit).not.toHaveBeenCalled();
    expect(store.get().phase).toBe('picking');
    expect(store.get().busy).toBeUndefined();
    expect(store.get().plan).toBeUndefined();
    expect(store.get().toast).toBeUndefined();
    expect(store.get().analysis?.id).toBe('a-long');
  });

  it('a long source with a saved history resumes its plan as before', async () => {
    const { planEdit } = fakeOpen(42 * 60_000, true);
    const store = createStore();
    await openClip(store, opened);
    expect(planEdit).not.toHaveBeenCalled();
    expect(store.get().phase).toBe('ready');
    expect(store.get().planId).toBe('p0');
  });

  it('a short source still starts a plan with planEdit', async () => {
    const { planEdit } = fakeOpen(180_000);
    const store = createStore();
    await openClip(store, opened);
    expect(planEdit).toHaveBeenCalledTimes(1);
    expect(store.get().phase).toBe('ready');
  });
});

describe('reload during Pick a moment', () => {
  it('remembers the long source and reopens it on picking', async () => {
    fakeOpen(42 * 60_000);
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        data.set(k, v);
      },
      removeItem: (k: string) => {
        data.delete(k);
      },
    };
    const before = createStore();
    rememberOpenClip(before, storage);
    await openClip(before, opened);
    expect(loadLastClip(storage)).toBe('a-long');

    const after = createStore();
    await resumeLastClip({
      storage,
      exists: () => Promise.resolve(true),
      open: async (analysisId) => {
        await openClip(after, () => Promise.resolve({ ok: true, analysisId }));
        return openedPhase(after.get().phase);
      },
    });
    expect(after.get().phase).toBe('picking');
    expect(after.get().analysis?.id).toBe('a-long');
    expect(loadLastClip(storage)).toBe('a-long');
  });
});

describe('openClip source title', () => {
  it('keeps the title it is given and clears an old one for a plain open', async () => {
    fakeOpen(42 * 60_000);
    const store = createStore();
    await openClip(store, opened, 'A talk');
    expect(store.get().sourceTitle).toBe('A talk');
    await openClip(store, opened);
    expect(store.get().sourceTitle).toBeUndefined();
  });
});
