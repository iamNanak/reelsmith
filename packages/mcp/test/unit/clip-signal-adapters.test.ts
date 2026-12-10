import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { engineError, err, ok } from '@reelsmith/schema';
import { createFakeLoudnessScanner } from '../../src/adapters/fakes/fake-loudness-scanner.adapter.js';
import { createFsFaceTrackReader } from '../../src/adapters/fs-face-track-reader.adapter.js';
import { createRealLoudnessScanner } from '../../src/adapters/real/real-loudness-scanner.adapter.js';
import { exampleAnalysis } from '../fixtures.js';

let work = '';
beforeEach(async () => {
  work = await mkdtemp(join(tmpdir(), 'reelsmith-signals-'));
});
afterEach(async () => {
  await rm(work, { recursive: true, force: true });
});

describe('createFsFaceTrackReader', () => {
  const samples = [{ atMs: 0, box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } }, { atMs: 100 }];

  it('reads face-track.json when the analysis says it is ready', async () => {
    const analysis = { ...exampleAnalysis(), faces: 'ready' as const };
    await mkdir(join(work, analysis.id), { recursive: true });
    await writeFile(
      join(work, analysis.id, 'face-track.json'),
      JSON.stringify({ version: 1, samples }),
    );
    expect(await createFsFaceTrackReader(work).read(analysis)).toEqual(samples);
  });

  it('is undefined without a ready track or with an unreadable file', async () => {
    const reader = createFsFaceTrackReader(work);
    const none = { ...exampleAnalysis(), faces: 'none' as const };
    expect(await reader.read(none)).toBeUndefined();
    const ready = { ...exampleAnalysis(), faces: 'ready' as const };
    await mkdir(join(work, ready.id), { recursive: true });
    await writeFile(join(work, ready.id, 'face-track.json'), '{"version":1}');
    expect(await reader.read(ready)).toBeUndefined();
  });
});

describe('createRealLoudnessScanner', () => {
  it("hands analyze the analysis folder and returns the track's steps", async () => {
    const dirs: string[] = [];
    const scanner = createRealLoudnessScanner(
      {
        scan: (req) => {
          dirs.push(req.dir);
          return Promise.resolve(ok({ version: 1, durationMs: 100, stepMs: 50, db: [-20, -21] }));
        },
      },
      work,
    );
    const track = await scanner.scan({ clipPath: '/a.mp4', analysisId: 'an-1', durationMs: 100 });
    expect(track.ok && track.value).toEqual({ stepMs: 50, db: [-20, -21] });
    expect(dirs).toEqual([join(work, 'an-1')]);
  });

  it('passes a scan failure on', async () => {
    const scanner = createRealLoudnessScanner(
      { scan: () => Promise.resolve(err(engineError('TOOL_MISSING', 'no ffmpeg'))) },
      work,
    );
    const track = await scanner.scan({ clipPath: '/a.mp4', analysisId: 'an-1', durationMs: 100 });
    expect(track.ok ? 'ok' : track.error.code).toBe('TOOL_MISSING');
  });
});

describe('createFakeLoudnessScanner', () => {
  it('gives the same varying track every time, one step per 50 ms', async () => {
    const scanner = createFakeLoudnessScanner();
    const a = await scanner.scan({ clipPath: '/a', analysisId: 'x', durationMs: 1000 });
    const b = await scanner.scan({ clipPath: '/a', analysisId: 'x', durationMs: 1000 });
    expect(a).toEqual(b);
    expect(a.ok && a.value.db).toHaveLength(20);
    expect(a.ok && new Set(a.value.db).size).toBeGreaterThan(3);
  });
});
