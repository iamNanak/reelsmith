// Shared behaviour for AnalysisStore and Masker.
import type { Analysis } from '@reelsmith/schema';
import { expect, it } from 'vitest';
import type { AnalysisStore, Masker, MaskRequest } from '../../src/ports/support.port.js';

export function analysisStoreContract(
  make: () => AnalysisStore,
  setup: { readonly dir: () => string; readonly analysis: Analysis },
): void {
  it('loads back exactly what it saved', async () => {
    const store = make();
    const saved = await store.save({ analysis: setup.analysis, dir: setup.dir() });
    expect(saved.ok).toBe(true);
    const loaded = await store.load({ id: setup.analysis.id, dir: setup.dir() });
    expect(loaded).toEqual({ ok: true, value: setup.analysis });
  });

  it('reports an unknown id as ANALYSIS_NOT_FOUND', async () => {
    const loaded = await make().load({ id: 'an-unknown', dir: setup.dir() });
    expect(!loaded.ok && loaded.error.code).toBe('ANALYSIS_NOT_FOUND');
  });
}

export function maskerContract(make: () => Masker, req: MaskRequest): void {
  it('returns a person-mask status', async () => {
    const result = await make().mask(req);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(['none', 'ready', 'unavailable']).toContain(result.value);
    }
  });

  it('answers a missing clip with a Result, never a throw', async () => {
    const result = await make().mask({ ...req, input: `${req.input}.missing` });
    if (result.ok) expect(['none', 'unavailable']).toContain(result.value);
    else expect(result.error.code).toMatch(/^[A-Z_]+$/);
  });

  it('stops with ABORTED (or an unavailable status) when already cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await make().mask({ ...req, signal: controller.signal });
    if (result.ok) expect(result.value).toBe('unavailable');
    else expect(result.error.code).toBe('ABORTED');
  });
}
