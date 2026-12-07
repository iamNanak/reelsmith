import { describe, expect, it } from 'vitest';
import type { MusicLibrary } from '../../src/ports/catalog.port.js';

export interface MusicLibrarySetup {
  readonly library: MusicLibrary;
  /** A catalogue track this setup has installed. */
  readonly installedId: string;
  /** A catalogue track this setup has not installed. */
  readonly missingId: string;
}

/** What list_assets, plan_edit and render rely on from any MusicLibrary. */
export function musicLibraryContract(name: string, make: () => Promise<MusicLibrarySetup>): void {
  describe(`MusicLibrary contract: ${name}`, () => {
    it('lists every catalogue track once, with its facts and whether it is installed', async () => {
      const { library, installedId, missingId } = await make();
      const tracks = await library.listTracks();
      const ids = tracks.map((track) => track.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(tracks.find((t) => t.id === installedId)?.installed).toBe(true);
      expect(tracks.find((t) => t.id === missingId)?.installed).toBe(false);
      for (const track of tracks) {
        expect(track.title.length).toBeGreaterThan(0);
        expect(track.moods.length).toBeGreaterThan(0);
        expect(track.bpm).toBeGreaterThan(0);
        expect(track.durationMs).toBeGreaterThan(0);
        expect(track.sizeBytes).toBeGreaterThan(0);
      }
    });

    it('names the install_assets call that installs the given tracks', async () => {
      const { library, missingId } = await make();
      expect(library.installCall([missingId])).toBe(
        `install_assets {"ids":["music:${missingId}"]}`,
      );
    });
  });
}
