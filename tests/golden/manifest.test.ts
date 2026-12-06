import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

interface GoldenClip {
  id: string;
  file: string;
  category: string;
}

interface Manifest {
  clips: GoldenClip[];
}

const goldenDir = import.meta.dirname;
const manifest = JSON.parse(readFileSync(join(goldenDir, 'manifest.json'), 'utf8')) as Manifest;

describe('golden manifest', () => {
  it('has unique clip ids', () => {
    const ids = manifest.clips.map((clip) => clip.id);

    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(manifest.clips)('clip $id has its media file', (clip) => {
    expect(existsSync(join(goldenDir, 'clips', clip.file))).toBe(true);
  });
});
