import { engineError, err, ok, type Analysis } from '@reelsmith/schema';
import type { ModelStore } from '../ports/model-store.port.js';
import type { AnalysisStore, Clock, Masker } from '../ports/support.port.js';

/**
 * Person masks are not built yet (the Vision helper is another package), so every clip is
 * reported as 'unavailable' and render falls back to no masked effects.
 */
export function createNoopMasker(): Masker {
  return { mask: () => Promise.resolve(ok('unavailable')) };
}

export function createSystemClock(): Clock {
  return { now: () => new Date() };
}

export function createFixedClock(iso: string): Clock {
  return { now: () => new Date(iso) };
}

/** Analyses kept in memory, keyed by dir and id. */
export function createMemoryAnalysisStore(): AnalysisStore {
  const saved = new Map<string, Analysis>();
  const key = (dir: string, id: string) => `${dir}\u0000${id}`;
  return {
    save: ({ analysis, dir }) => {
      saved.set(key(dir, analysis.id), structuredClone(analysis));
      return Promise.resolve(ok(`${dir}/${analysis.id}.json`));
    },
    load: ({ id, dir }) => {
      const analysis = saved.get(key(dir, id));
      return Promise.resolve(
        analysis === undefined
          ? err(engineError('ANALYSIS_NOT_FOUND', `No analysis "${id}".`))
          : ok(structuredClone(analysis)),
      );
    },
  };
}

/** Model store over a fixed id → path map. */
export function createFakeModelStore(paths: Readonly<Record<string, string>>): ModelStore {
  return {
    locate: (id) => {
      const path = paths[id];
      return Promise.resolve(
        path === undefined
          ? err(engineError('MODEL_MISSING', `The ${id} model is not downloaded.`))
          : ok(path),
      );
    },
  };
}
