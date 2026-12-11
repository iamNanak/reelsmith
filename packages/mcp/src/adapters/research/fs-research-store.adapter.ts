import { join } from 'node:path';
import { engineError, err, ok } from '@reelsmith/schema';
import type { ResearchRecord } from '../../domain/broll-research.js';
import type { ResearchStore } from '../../ports/broll-research.port.js';
import { readJson, writeFileAtomic } from '../fs-atomic.js';

const ID = /^rr-[0-9a-f]{12}$/u;

function isRecord(value: unknown, id: string): value is ResearchRecord {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<ResearchRecord>;
  const lists = [v.beats, v.candidates, v.windows, v.downloads];
  return v.version === 1 && v.id === id && lists.every((list) => Array.isArray(list));
}

/** `<workDir>/broll-research/<id>.json`, downloads in `<workDir>/broll-research/<id>/`. */
export function createFsResearchStore(workDir: string): ResearchStore {
  const root = join(workDir, 'broll-research');
  const unknown = (id: string) =>
    err(
      engineError(
        'BROLL_RESEARCH_UNKNOWN',
        `There is no B-roll research "${id}".`,
        'Use the researchId returned by research_broll.',
      ),
    );
  return {
    folderFor: (id) => join(root, id),
    load: async (id) => {
      if (!ID.test(id)) return unknown(id);
      const value = await readJson(join(root, `${id}.json`));
      if (!isRecord(value, id)) return unknown(id);
      return ok(value);
    },
    save: async (record) => {
      try {
        await writeFileAtomic(join(root, `${record.id}.json`), JSON.stringify(record, null, 1));
        return ok(undefined);
      } catch (error) {
        return err(
          engineError('WORK_WRITE_FAILED', `Could not save ${record.id}: ${String(error)}`),
        );
      }
    },
  };
}
