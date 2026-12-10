import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { engineError, err, ok, type Analysis } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { faceTrackPathIn, shotChangesIn, withFallback } from '../../src/container-real-analyze.js';
import { exampleAnalysis } from '../fixtures.js';

const request = {
  input: '/clips/take1.mov',
  outDir: '/work/an-1',
  media: exampleAnalysis().media,
};

describe('person masker on macOS', () => {
  it('uses Apple Vision, and ONNX only when the Vision helper is not installed', async () => {
    const calls: string[] = [];
    const onnx = {
      mask: () => {
        calls.push('onnx');
        return Promise.resolve(ok('ready' as const));
      },
    };
    const vision = (result: Awaited<ReturnType<typeof onnx.mask>> | ReturnType<typeof err>) => ({
      mask: () => {
        calls.push('vision');
        return Promise.resolve(result as never);
      },
    });
    await withFallback(vision(ok('ready')), onnx).mask(request);
    expect(calls).toEqual(['vision']);
    calls.length = 0;
    const missing = err(engineError('TOOL_MISSING', 'The person-mask helper was not found.'));
    expect(await withFallback(vision(missing), onnx).mask(request as never)).toEqual(ok('ready'));
    expect(calls).toEqual(['vision', 'onnx']);
    calls.length = 0;
    const failed = err(engineError('MASK_FAILED', 'Vision crashed'));
    expect(await withFallback(vision(failed), onnx).mask(request as never)).toEqual(failed);
    expect(calls).toEqual(['vision']);
  });
});

describe('face track path', () => {
  it('points next to the person mask only when the face track is ready', () => {
    const analysis: Analysis = { ...exampleAnalysis(), faces: 'ready' };
    expect(faceTrackPathIn(analysis, '/work')).toBe(join('/work', analysis.id, 'face-track.json'));
    expect(faceTrackPathIn({ ...analysis, faces: 'none' }, '/work')).toBeUndefined();
    expect(faceTrackPathIn({ ...analysis, faces: undefined }, '/work')).toBeUndefined();
  });
});

describe('shotChangesIn', () => {
  it('reads each later shot start from shots.json, and nothing without one', async () => {
    const workDir = await mkdtemp(join(tmpdir(), 'shots-'));
    try {
      const analysis = exampleAnalysis();
      expect(await shotChangesIn(analysis, workDir)).toEqual({});
      await mkdir(join(workDir, analysis.id));
      const shots = [{ startMs: 0 }, { startMs: 1200 }, { startMs: 4800 }];
      await writeFile(join(workDir, analysis.id, 'shots.json'), JSON.stringify({ shots }));
      expect(await shotChangesIn(analysis, workDir)).toEqual({ shotChangesMs: [1200, 4800] });
      await writeFile(join(workDir, analysis.id, 'shots.json'), '{not json');
      expect(await shotChangesIn(analysis, workDir)).toEqual({});
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });
});
