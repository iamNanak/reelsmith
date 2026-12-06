// Shared behaviour for AnalysisStore and Masker.
import type { Analysis } from '@reelsmith/schema';
import { expect, it } from 'vitest';
import type { AnalysisStore, Masker } from '../../src/ports/support.port.js';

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

export function maskerContract(make: () => Masker, paths: { input: string; outDir: string }): void {
  it('returns a person-mask status', async () => {
    const result = await make().mask({ input: paths.input, outDir: paths.outDir });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(['none', 'ready', 'unavailable']).toContain(result.value);
    }
  });
}
