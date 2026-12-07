// Shared behaviour every MediaProbe / FileInspector / AudioExtractor / StillExtractor must
// show. Run against the fakes (unit) and the real adapters (integration).
import { isAbsolute } from 'node:path';
import { expect, it } from 'vitest';
import type {
  AudioExtractor,
  FileInspector,
  MediaProbe,
  StillExtractor,
} from '../../src/ports/media.port.js';

export interface ClipPaths {
  /** A readable clip with video and audio. */
  readonly good: string;
  /** A path that does not exist. */
  readonly missing: string;
}

export function mediaProbeContract(make: () => MediaProbe, paths: ClipPaths): void {
  it('probes a good clip into display-size facts', async () => {
    const result = await make().probe({ path: paths.good });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.durationMs).toBeGreaterThan(0);
      expect(result.value.width).toBeGreaterThan(0);
      expect(result.value.hasAudio).toBe(true);
    }
  });

  it('reports a missing clip as CLIP_NOT_FOUND', async () => {
    const result = await make().probe({ path: paths.missing });
    expect(!result.ok && result.error.code).toBe('CLIP_NOT_FOUND');
  });
}

export function fileInspectorContract(make: () => FileInspector, paths: ClipPaths): void {
  it('returns size and a lowercase sha256', async () => {
    const result = await make().inspect({ path: paths.good });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.sizeBytes).toBeGreaterThan(0);
      expect(result.value.sha256).toMatch(/^[a-f0-9]{64}$/);
    }
  });

  it('reports a missing file as CLIP_NOT_FOUND', async () => {
    const result = await make().inspect({ path: paths.missing });
    expect(!result.ok && result.error.code).toBe('CLIP_NOT_FOUND');
  });

  it('says whether a file exists without reading it', async () => {
    expect(await make().exists({ path: paths.good })).toBe(true);
    expect(await make().exists({ path: paths.missing })).toBe(false);
  });
}

export interface AudioPaths extends ClipPaths {
  readonly output: string;
  /** Checks the written file; fakes record instead of writing. */
  readonly written: (path: string) => Promise<boolean>;
}

export function audioExtractorContract(make: () => AudioExtractor, paths: AudioPaths): void {
  it('writes the wav for a good clip', async () => {
    const result = await make().extract({ input: paths.good, output: paths.output });
    expect(result.ok).toBe(true);
    expect(await paths.written(paths.output)).toBe(true);
  });

  it('fails for a missing clip', async () => {
    const result = await make().extract({ input: paths.missing, output: paths.output });
    expect(result.ok).toBe(false);
  });
}

export function stillExtractorContract(
  make: () => StillExtractor,
  paths: ClipPaths & { readonly outDir: string },
): void {
  it('returns one absolute JPEG path per requested time, in order', async () => {
    const result = await make().extract({
      input: paths.good,
      atMs: [500, 1500],
      outDir: paths.outDir,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.map((still) => still.atMs)).toEqual([500, 1500]);
      for (const still of result.value) {
        expect(isAbsolute(still.path)).toBe(true);
        expect(still.path).toMatch(/\.jpg$/);
      }
    }
  });

  it('returns nothing when no times are asked for', async () => {
    const result = await make().extract({ input: paths.good, atMs: [], outDir: paths.outDir });
    expect(result).toEqual({ ok: true, value: [] });
  });
}
