import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProcessRunner } from '@reelsmith/platform';
import type { Analysis } from '@reelsmith/schema';
import { afterAll, describe, expect, it } from 'vitest';
import { createAppleVisionMasker } from '../../src/adapters/apple-vision-masker.adapter.js';
import { findVisionHelper } from '../../src/adapters/vision-helper.js';

const media: Analysis['media'] = {
  path: '/clips/long.mov',
  sha256: 'a'.repeat(64),
  sizeBytes: 1,
  durationMs: 180_000,
  width: 1080,
  height: 1920,
  rotation: 0,
  fps: 30,
  frameRate: { num: 30, den: 1 },
  isVfr: false,
  hasAudio: true,
  colour: { transfer: 'sdr' },
};

function setup(freeBytes: number) {
  const spawned: string[] = [];
  const runner: ProcessRunner = {
    run: () => Promise.reject(new Error('not expected')),
    spawn: (cmd) => {
      spawned.push(cmd.file);
      throw new Error('not expected');
    },
    spawnFrames: (cmd) => {
      spawned.push(cmd.file);
      throw new Error('not expected');
    },
  };
  const masker = createAppleVisionMasker({
    runner,
    ffmpeg: 'ffmpeg',
    ffprobe: 'ffprobe',
    helper: 'reelsmith-vision',
    fs: {
      ensureDir: () => Promise.resolve(),
      freeBytes: () => Promise.resolve(freeBytes),
      remove: () => Promise.resolve(),
    },
    platform: 'darwin',
  });
  return { masker, spawned };
}

describe('AppleVisionMasker before any process runs', () => {
  it('fails soft with DISK_FULL when a 180 s mask would not fit', async () => {
    const { masker, spawned } = setup(100_000_000);
    const result = await masker.mask({ input: media.path, outDir: '/work/an-1', media });
    expect(!result.ok && result.error.code).toBe('DISK_FULL');
    expect(spawned).toEqual([]);
  });

  it('reports FRAME_RATE_UNKNOWN when the media has no frame grid', async () => {
    const { masker } = setup(10e9);
    const gridless: Analysis['media'] = { ...media };
    delete (gridless as { frameRate?: unknown }).frameRate;
    const result = await masker.mask({ input: media.path, outDir: '/w', media: gridless });
    expect(!result.ok && result.error.code).toBe('FRAME_RATE_UNKNOWN');
  });
});

describe('findVisionHelper', () => {
  const root = mkdtempSync(join(tmpdir(), 'rs-helper-'));
  const repoBuild = join(root, 'native/vision/bin/reelsmith-vision');
  // A bare program name on PATH means `<name>.exe` on Windows.
  const exe = process.platform === 'win32' ? '.exe' : '';
  const onPath = join(root, `path-bin/reelsmith-vision${exe}`);
  for (const file of [repoBuild, onPath]) {
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, '#!/bin/sh\n');
    chmodSync(file, 0o755);
  }
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });
  const pathEnv = { PATH: join(root, 'path-bin') };

  it('prefers REELSMITH_VISION_BIN', async () => {
    const env = { ...pathEnv, REELSMITH_VISION_BIN: '/custom/vision' };
    expect(await findVisionHelper({ env, repoRoot: root })).toBe('/custom/vision');
  });

  it('then the repo build', async () => {
    expect(await findVisionHelper({ env: pathEnv, repoRoot: root })).toBe(repoBuild);
  });

  it('then PATH, then the bare name', async () => {
    const elsewhere = join(root, 'nothing-here');
    expect(await findVisionHelper({ env: pathEnv, repoRoot: elsewhere })).toBe(onPath);
    expect(await findVisionHelper({ env: { PATH: elsewhere }, repoRoot: elsewhere })).toBe(
      'reelsmith-vision',
    );
  });
});
