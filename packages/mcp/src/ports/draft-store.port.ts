import type { DraftFile } from '../domain/draft-prune.js';
import type { StoredMeta } from '../domain/draft-meta.js';

export type { AudioMeta, DraftMeta, StoredMeta } from '../domain/draft-meta.js';

/**
 * The draft cache folder (under REELSMITH_HOME, so the Studio's media route serves it): draft
 * files by name, each with its meta saved as `<name>.json`.
 */
export interface DraftStore {
  /** Makes the folder, so a renderer can write a draft file into it. */
  ready(): Promise<void>;
  /** Absolute path of a draft file in the folder. */
  pathOf(name: string): string;
  exists(name: string): Promise<boolean>;
  /** Every file in the folder (an absent folder lists nothing). */
  list(): Promise<DraftFile[]>;
  /** The parsed `<name>.json`, or undefined when it is missing or unreadable. */
  readMeta(name: string): Promise<unknown>;
  writeMeta(name: string, meta: StoredMeta): Promise<void>;
  /** Marks a draft (and its meta) used now, for least-recently-used pruning. */
  touch(name: string): Promise<void>;
  /** Renames a finished draft file into place (replacing one of that name). */
  rename(from: string, to: string): Promise<void>;
  /** Deletes a file; a missing one is fine. */
  remove(name: string): Promise<void>;
}
