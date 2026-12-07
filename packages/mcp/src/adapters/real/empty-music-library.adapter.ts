import type { MusicLibrary } from '../../ports/catalog.port.js';

/** Phase 1 bundles no music, so no plan can name a track (plan_edit says so). */
export function createEmptyMusicLibrary(): MusicLibrary {
  return { listTrackIds: () => Promise.resolve([]) };
}
