import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clipPath, clipsRequired, ManifestSchema, readManifest } from './manifest.js';

const manifest = readManifest();

describe('golden manifest', () => {
  it('matches the manifest schema', () => {
    expect(() => ManifestSchema.parse(manifest)).not.toThrow();
  });

  it('has unique clip ids', () => {
    const ids = manifest.clips.map((clip) => clip.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('stores each clip under its own id', () => {
    for (const clip of manifest.clips) {
      expect(clip.file.startsWith(`${clip.id}/`)).toBe(true);
    }
  });

  // Clip media is gitignored, so it is only checked where it was synced (or when required).
  it.each(manifest.clips)('clip $id has its media file (skipped when not synced)', (clip) => {
    const present = existsSync(clipPath(clip));
    if (!present && !clipsRequired()) {
      return;
    }
    expect(present).toBe(true);
  });
});
